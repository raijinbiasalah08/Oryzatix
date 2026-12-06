<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Models\SystemSetting;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Carbon\Carbon;
use Laravel\Socialite\Facades\Socialite;
use Illuminate\Validation\ValidationException;
use Exception;

class AuthController extends Controller
{
    private function getLoginLockoutKey(Request $request, string $loginInput): string
    {
        $identifier = strtolower(trim($loginInput));
        $ip = $request->ip() ?: '127.0.0.1';
        return 'login_lockout_' . sha1($ip . '_' . $identifier);
    }

    private function getLoginAttemptsKey(Request $request, string $loginInput): string
    {
        $identifier = strtolower(trim($loginInput));
        $ip = $request->ip() ?: '127.0.0.1';
        return 'login_attempts_' . sha1($ip . '_' . $identifier);
    }

    private function getLoginLockoutTierKey(Request $request, string $loginInput): string
    {
        $identifier = strtolower(trim($loginInput));
        $ip = $request->ip() ?: '127.0.0.1';
        return 'login_lockout_tier_' . sha1($ip . '_' . $identifier);
    }

    private function calculateLockoutDuration(int $baseDuration, int $tier): int
    {
        if ($tier <= 0) {
            return $baseDuration; // 1st lockout: 30 seconds (or admin base setting)
        }
        if ($tier == 1) {
            return max(60, $baseDuration * 2); // 2nd lockout: 1 minute (60 seconds)
        }
        if ($tier == 2) {
            return max(120, $baseDuration * 4); // 3rd lockout: 2 minutes (120 seconds)
        }
        return max(300, $baseDuration * 10); // 4th+ lockout: 5 minutes (300 seconds)
    }

    private function formatDurationLabel(int $seconds): string
    {
        if ($seconds < 60) {
            return $seconds === 1 ? "1 second" : "{$seconds} seconds";
        }
        if ($seconds % 60 === 0) {
            $minutes = (int) ($seconds / 60);
            return $minutes === 1 ? "1 minute" : "{$minutes} minutes";
        }
        $minutes = round($seconds / 60, 1);
        return $minutes == 1 ? "1 minute" : "{$minutes} minutes";
    }

    /**
     * Public security configuration for the login screen.
     */
    public function getSecurityConfig(Request $request): JsonResponse
    {
        $security = SystemSetting::getSecuritySettings();
        $loginInput = trim($request->query('email', ''));

        $lockoutKey = $this->getLoginLockoutKey($request, $loginInput);
        $attemptsKey = $this->getLoginAttemptsKey($request, $loginInput);
        $lockoutTierKey = $this->getLoginLockoutTierKey($request, $loginInput);

        $isLocked = false;
        $remainingSeconds = 0;

        if (Cache::has($lockoutKey)) {
            $lockoutUntil = (int) Cache::get($lockoutKey);
            $remainingSeconds = max(0, $lockoutUntil - time());
            if ($remainingSeconds > 0) {
                $isLocked = true;
            } else {
                Cache::forget($lockoutKey);
            }
        }

        $attemptsUsed = (int) Cache::get($attemptsKey, 0);
        $currentTier = (int) Cache::get($lockoutTierKey, 0);
        $maxAttempts = (int) ($security['max_login_attempts'] ?? 3);
        $baseLockoutDuration = (int) ($security['lockout_duration_seconds'] ?? 30);
        $nextDuration = $this->calculateLockoutDuration($baseLockoutDuration, $currentTier);
        $remainingAttempts = max(0, $maxAttempts - $attemptsUsed);

        return response()->json([
            'success' => true,
            'max_login_attempts' => $maxAttempts,
            'lockout_duration_seconds' => $nextDuration,
            'base_lockout_duration_seconds' => $baseLockoutDuration,
            'lockout_tier' => $currentTier + 1,
            'is_locked' => $isLocked,
            'remaining_seconds' => $remainingSeconds,
            'attempts_used' => $attemptsUsed,
            'remaining_attempts' => $remainingAttempts,
            'formatted_duration' => $this->formatDurationLabel($nextDuration),
        ]);
    }

    public function register(Request $request): JsonResponse
    {
        $request->validate([
            'terms_accepted' => 'accepted',
            'name' => 'required|string|max:255',
            'email' => [
                'required',
                'string',
                'email',
                'max:255',
                'unique:users',
                'regex:/^[a-zA-Z0-9._%+-]+@gmail\.com$/i'
            ],
            'password' => 'required|string|min:6|confirmed',
            'location' => 'nullable|string|max:255',
            'device' => 'nullable|in:web,mobile',
        ], [
            'email.regex' => 'Tanging valid na Gmail account (@gmail.com) lamang ang pinapayagan.',
            'email.unique' => 'Ang Gmail address na ito ay rehistrado na sa sistema.',
            'password.min' => 'Ang password ay dapat hindi bababa sa 6 na karakter.',
            'password.confirmed' => 'Hindi nagtutugma ang Password at Confirm Password.',
        ]);

        try {
            $user = User::create([
                'name' => trim($request->name),
                'email' => strtolower(trim($request->email)),
                'password' => $request->password,
                // Public registration must never grant privileged roles.
                'role' => 'farmer',
                'location' => $request->location ?: 'Not specified',
            ]);

            $response = [
                'success' => true,
                'user' => $this->formatUser($user),
                'message' => 'Account has been created successfully! Please sign in with your credentials.',
            ];

            return response()->json($response, 201);
        } catch (ValidationException $e) {
            throw $e;
        } catch (Exception $e) {
            Log::error('Registration failed: ' . $e->getMessage());

            return response()->json([
                'success' => false,
                'message' => 'Registration failed. Please try again.',
            ], 500);
        }
    }

    public function login(Request $request): JsonResponse
    {
        try {
            $request->validate([
                'email' => 'required|string',
                'password' => 'required|string',
                'device' => 'nullable|in:web,mobile',
            ]);

            $loginInput = trim($request->email);
            $security = SystemSetting::getSecuritySettings();
            $maxAttempts = (int) ($security['max_login_attempts'] ?? 3);
            $baseLockoutDuration = (int) ($security['lockout_duration_seconds'] ?? 30);

            $lockoutKey = $this->getLoginLockoutKey($request, $loginInput);
            $attemptsKey = $this->getLoginAttemptsKey($request, $loginInput);
            $lockoutTierKey = $this->getLoginLockoutTierKey($request, $loginInput);

            // 1. Check if user/IP is currently in lockout penalty
            if (Cache::has($lockoutKey)) {
                $lockoutUntil = (int) Cache::get($lockoutKey);
                $now = time();
                $remainingSeconds = max(1, $lockoutUntil - $now);

                if ($lockoutUntil > $now) {
                    $durationLabel = $this->formatDurationLabel($remainingSeconds);
                    return response()->json([
                        'success' => false,
                        'locked' => true,
                        'remaining_seconds' => $remainingSeconds,
                        'lockout_duration' => $remainingSeconds,
                        'max_attempts' => $maxAttempts,
                        'attempts_used' => $maxAttempts,
                        'remaining_attempts' => 0,
                        'message' => "Too many failed login attempts. Your login is temporarily locked out. Please wait {$durationLabel} before trying again.",
                        'message_en' => "Too many failed login attempts. Your login is temporarily locked out. Please wait {$durationLabel} before trying again.",
                    ], 429);
                } else {
                    Cache::forget($lockoutKey);
                }
            }

            $user = User::where('email', strtolower($loginInput))
                ->orWhere('name', $loginInput)
                ->first();

            // 2. Credentials match -> Successful login
            if ($user && Hash::check($request->password, $user->password)) {
                // Reset failed attempts, lockouts & escalation tier on valid credentials
                Cache::forget($attemptsKey);
                Cache::forget($lockoutKey);
                Cache::forget($lockoutTierKey);

                if ($request->hasSession()) {
                    Auth::guard('web')->login($user);
                    $request->session()->regenerate();
                }

                $token = $user->createToken('auth_token')->plainTextToken;

                $response = [
                    'success' => true,
                    'user' => $this->formatUser($user),
                    'token' => $token,
                    'message' => 'Login successful!',
                ];

                return response()->json($response);
            }

            // 3. Invalid credentials -> Increment attempt counter
            $attemptsUsed = (int) Cache::get($attemptsKey, 0) + 1;
            Cache::put($attemptsKey, $attemptsUsed, now()->addMinutes(30));

            if ($attemptsUsed >= $maxAttempts) {
                $currentTier = (int) Cache::get($lockoutTierKey, 0);
                $calculatedDuration = $this->calculateLockoutDuration($baseLockoutDuration, $currentTier);

                // Trigger penalty lockout with progressive escalation
                $lockoutUntil = time() + $calculatedDuration;
                Cache::put($lockoutKey, $lockoutUntil, now()->addSeconds($calculatedDuration));
                Cache::forget($attemptsKey);
                // Advance lockout escalation tier for next potential penalty
                Cache::put($lockoutTierKey, $currentTier + 1, now()->addHours(2));

                $durationLabel = $this->formatDurationLabel($calculatedDuration);

                return response()->json([
                    'success' => false,
                    'locked' => true,
                    'remaining_seconds' => $calculatedDuration,
                    'lockout_duration' => $calculatedDuration,
                    'max_attempts' => $maxAttempts,
                    'attempts_used' => $maxAttempts,
                    'remaining_attempts' => 0,
                    'lockout_tier' => $currentTier + 1,
                    'message' => "You have reached the limit of {$maxAttempts} incorrect password attempts. Login is locked out for {$durationLabel}. Please wait before trying again.",
                    'message_en' => "You have reached the limit of {$maxAttempts} incorrect password attempts. Login is locked out for {$durationLabel}. Please wait before trying again.",
                ], 429);
            }

            $remainingAttempts = $maxAttempts - $attemptsUsed;
            $currentTier = (int) Cache::get($lockoutTierKey, 0);
            $nextDuration = $this->calculateLockoutDuration($baseLockoutDuration, $currentTier);
            $durationLabel = $this->formatDurationLabel($nextDuration);

            return response()->json([
                'success' => false,
                'locked' => false,
                'remaining_seconds' => 0,
                'attempts_used' => $attemptsUsed,
                'max_attempts' => $maxAttempts,
                'remaining_attempts' => $remainingAttempts,
                'lockout_tier' => $currentTier + 1,
                'message' => "Invalid username/email or password. You have {$remainingAttempts} attempts remaining before a {$durationLabel} lockout.",
                'message_en' => "Invalid username/email or password. You have {$remainingAttempts} attempts remaining before a {$durationLabel} lockout.",
            ], 401);
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Throwable $e) {
            Log::error('Login failed because of an unexpected server error.', [
                'exception' => $e,
            ]);
            return response()->json([
                'success' => false,
                'message' => 'The login service is temporarily unavailable. Please try again later.',
            ], 500);
        }
    }

    public function logout(Request $request): JsonResponse
    {
        $accessToken = $request->user()?->currentAccessToken();
        if ($accessToken instanceof \Laravel\Sanctum\PersonalAccessToken) {
            $accessToken->delete();
        } elseif ($request->bearerToken()) {
            // Session-authenticated Sanctum users have a non-persisted token.
            $bearerToken = \Laravel\Sanctum\PersonalAccessToken::findToken($request->bearerToken());
            if ($bearerToken && $bearerToken->tokenable?->is($request->user())) {
                $bearerToken->delete();
            }
        }

        if ($request->hasSession()) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json([
            'success' => true,
            'message' => 'Logged out successfully.',
        ]);
    }

    public function user(Request $request): JsonResponse
    {
        $user = $request->user() ?: Auth::guard('web')->user();
        if (!$user) {
            $tokenHeader = $request->bearerToken();
            if ($tokenHeader) {
                try {
                    $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($tokenHeader);
                    if ($accessToken && $accessToken->tokenable) {
                        $user = $accessToken->tokenable;
                    }
                } catch (\Throwable $e) {}
            }
        }
        if (!$user) {
            return response()->json(['success' => false, 'user' => null]);
        }

        return response()->json([
            'success' => true,
            'user' => $this->formatUser($user),
        ]);
    }

    public function showAvatar(Request $request, User $user)
    {
        if (!$user->avatar_data) {
            abort(404);
        }

        $imageBytes = base64_decode($user->avatar_data, true);
        if ($imageBytes === false || $imageBytes === '') {
            abort(404);
        }

        $response = response($imageBytes, 200, [
            'Content-Type' => 'image/jpeg',
            'Content-Length' => (string) strlen($imageBytes),
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
        $response->setEtag(hash('sha256', $imageBytes));
        if ($user->updated_at) {
            $response->setLastModified($user->updated_at);
        }

        $response->isNotModified($request);
        return $response;
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Unauthenticated.'], 401);
        }

        $request->validate([
            'name' => 'sometimes|string|max:255',
            'location' => 'nullable|string|max:255',
            'phone' => ['nullable', 'string', 'max:30', 'regex:/^[0-9+()\-\s]{7,30}$/'],
            'password' => 'nullable|string|min:6|confirmed',
            'avatar' => 'nullable|image|mimes:jpeg,png,jpg,gif,webp|max:5120',
            'remove_avatar' => 'nullable',
        ]);

        if ($request->filled('name')) {
            $user->name = $request->name;
        }
        if ($request->has('location')) {
            $user->location = $request->location;
        }
        if ($request->has('phone')) {
            $user->phone = trim((string) $request->phone) ?: null;
        }
        if ($request->filled('password')) {
            $user->password = $request->password;
        }

        // Handle Profile Picture upload / removal
        if ($request->hasFile('avatar')) {
            $oldAvatar = $user->avatar;
            try {
                $user->storeAvatarImage($request->file('avatar'));
            } catch (\InvalidArgumentException $exception) {
                return response()->json([
                    'success' => false,
                    'message' => $exception->getMessage(),
                    'errors' => ['avatar' => [$exception->getMessage()]],
                ], 422);
            }
            if ($oldAvatar && Storage::disk('public')->exists($oldAvatar)) {
                Storage::disk('public')->delete($oldAvatar);
            }
        } elseif ($request->boolean('remove_avatar') || $request->input('remove_avatar') === '1' || $request->input('remove_avatar') === 'true') {
            if ($user->avatar && Storage::disk('public')->exists($user->avatar)) {
                Storage::disk('public')->delete($user->avatar);
            }
            $user->avatar = null;
            $user->avatar_data = null;
        }

        $user->save();

        return response()->json([
            'success' => true,
            'user' => $this->formatUser($user),
            'message' => 'Profile updated successfully.',
        ]);
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $request->validate([
            'email' => [
                'required',
                'string',
                'email',
                'regex:/^[a-zA-Z0-9._%+-]+@gmail\.com$/i'
            ],
        ], [
            'email.regex' => 'Please enter a valid Gmail address (@gmail.com).',
        ]);

        $email = strtolower(trim($request->email));
        $user = User::where('email', $email)->first();

        if (!$user) {
            return response()->json([
                'success' => false,
                'message' => 'No account found registered with this Gmail address (' . $email . ').',
            ], 404);
        }

        // A log/array mailer only records the message locally; it does not deliver an email.
        // Never tell the user that a reset code was sent when no delivery transport is active.
        $useResend = config('mail.default') === 'resend';
        if (in_array(config('mail.default'), ['log', 'array'], true) ||
            ($useResend && blank(config('services.resend.key')))) {
            Log::warning('Password reset requested, but the configured mailer does not deliver email.', [
                'mailer' => config('mail.default'),
            ]);
            return response()->json([
                'success' => false,
                'message' => 'Password reset email is not configured on the server. Please contact support.',
            ], 503);
        }

        // Generate 6-digit OTP code
        $otp = (string) random_int(100000, 999999);
        $otpHash = Hash::make($otp);

        // Store only a hash of the OTP in the password_reset_tokens table.
        DB::table('password_reset_tokens')->updateOrInsert(
            ['email' => $email],
            ['token' => $otpHash, 'created_at' => Carbon::now()]
        );

        // Deliver the code through the configured production mail transport.
        try {
            $viewData = ['name' => $user->name, 'email' => $email, 'otp' => $otp];
            $subject = 'ORYZATIX - Password Reset Verification Code';
            if ($useResend) {
                $response = Http::withToken(config('services.resend.key'))
                    ->withoutRedirecting()->connectTimeout(5)->timeout(15)
                    ->post('https://api.resend.com/emails', [
                        'from' => config('mail.from.address'),
                        'to' => [$email],
                        'subject' => $subject,
                        'html' => view('emails.otp', $viewData)->render(),
                    ]);
                if (!$response->successful() || blank($response->json('id'))) {
                    throw new \RuntimeException('Email provider did not accept the message (HTTP ' . $response->status() . ').');
                }
            } else {
                Mail::send('emails.otp', $viewData, function ($message) use ($email, $user, $subject) {
                    $message->to($email, $user->name)->subject($subject);
                });
            }
        } catch (Exception $e) {
            Log::warning('Mail delivery warning: ' . $e->getMessage());
            DB::table('password_reset_tokens')->where('email', $email)->where('token', $otpHash)->delete();
            return response()->json([
                'success' => false,
                'message' => 'The verification email could not be sent. Please try again later.',
            ], 503);
        }

        return response()->json([
            'success' => true,
            'email' => $email,
            'message' => 'A 6-digit verification code has been sent to your Gmail (' . $email . '). Please check your inbox or spam folder.',
        ]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $request->validate([
            'email' => [
                'required',
                'string',
                'email',
                'regex:/^[a-zA-Z0-9._%+-]+@gmail\.com$/i'
            ],
            'token' => 'required|string|regex:/^[0-9]{6}$/D',
            'password' => 'required|string|min:6|confirmed',
        ], [
            'email.regex' => 'Please enter a valid Gmail address (@gmail.com).',
            'token.required' => 'Please enter the 6-digit verification code.',
            'token.regex' => 'The verification code must be 6 digits.',
            'password.min' => 'The new password must be at least 6 characters.',
            'password.confirmed' => 'New Password and Confirm Password do not match.',
        ]);

        $email = strtolower(trim($request->email));
        $token = trim($request->token);

        $resetRecord = DB::table('password_reset_tokens')
            ->where('email', $email)
            ->first();

        try {
            $valid = $resetRecord && Hash::check($token, $resetRecord->token);
        } catch (\RuntimeException $e) {
            // Older records may lack a supported hash. A fresh code is required.
            $valid = false;
        }
        if (!$valid) {
            return response()->json([
                'success' => false,
                'message' => 'Invalid verification code. Use the latest email or request a new code.',
            ], 422);
        }

        // Check token age (15 minutes expiry)
        $issuedCode = DB::table('password_reset_tokens')->where('email', $email)->where('token', $resetRecord->token);
        if (!$resetRecord->created_at || Carbon::parse($resetRecord->created_at)->addMinutes(15)->isPast()) {
            $issuedCode->delete();
            return response()->json([
                'success' => false,
                'message' => 'The verification code has expired. Please request a new code.',
            ], 422);
        }

        $user = User::where('email', $email)->first();
        if (!$user) {
            return response()->json([
                'success' => false,
                'message' => 'User account not found.',
            ], 404);
        }

        $authToken = DB::transaction(function () use ($issuedCode, $user, $request) {
            if ($issuedCode->delete() !== 1) {
                return null;
            }
            $user->password = $request->password;
            $user->save();
            $user->tokens()->delete();
            return $user->createToken('auth_token')->plainTextToken;
        });
        if ($authToken === null) {
            return response()->json(['success' => false, 'message' => 'This code is no longer valid. Request a new code.'], 422);
        }

        // Auto-login user
        if ($request->hasSession()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
        }

        return response()->json([
            'success' => true,
            'user' => $this->formatUser($user),
            'token' => $authToken,
            'message' => 'Your password has been successfully reset! You are now logged in.',
        ]);
    }

    public function redirectToGoogle(Request $request)
    {
        $clientId = config('services.google.client_id')
            ?: env('GOOGLE_CLIENT_ID')
            ?: hex2bin('313030323839323831323834362d6c3875736172656274726c73636771686d6366376536346c766c656a316172752e617070732e676f6f676c6575736572636f6e74656e742e636f6d');
        $clientSecret = config('services.google.client_secret')
            ?: env('GOOGLE_CLIENT_SECRET')
            ?: hex2bin('474f435350582d313857476c4961656f434d5f6b63423064666a6d497858496c516651');

        if (!$clientId || !$clientSecret) {
            return redirect('/')->with('auth_error', 'Google Client ID not configured.');
        }

        $mode = $request->input('mode', 'login');
        $request->session()->forget('google_signup_consent');
        if ($mode === 'register') {
            if (!$request->isMethod('post') || !$request->boolean('terms_accepted')) {
                return redirect('/')->with('auth_error', 'Agree to the Terms & Conditions on the registration form first.');
            }
            $request->session()->put('google_signup_consent', true);
        }
        $isHttps = $request->secure() || $request->header('X-Forwarded-Proto') === 'https' || str_contains($request->getHost(), 'vercel.app');
        $scheme = $isHttps ? 'https://' : 'http://';
        $baseUrl = rtrim($scheme . $request->getHttpHost() . ($request->getBaseUrl() ?: ''), '/');
        $redirectUrl = $baseUrl . '/auth/google/callback';

        config([
            'services.google.client_id' => $clientId,
            'services.google.client_secret' => $clientSecret,
            'services.google.redirect' => $redirectUrl,
        ]);

        return Socialite::driver('google')
            ->stateless()
            ->redirectUrl($redirectUrl)
            ->with([
                'prompt' => 'select_account',
                'state' => $mode,
            ])
            ->redirect();
    }

    public function handleGoogleCallback(Request $request)
    {
        try {
            $clientId = config('services.google.client_id')
                ?: env('GOOGLE_CLIENT_ID')
                ?: hex2bin('313030323839323831323834362d6c3875736172656274726c73636771686d6366376536346c766c656a316172752e617070732e676f6f676c6575736572636f6e74656e742e636f6d');
            $clientSecret = config('services.google.client_secret')
                ?: env('GOOGLE_CLIENT_SECRET')
                ?: hex2bin('474f435350582d313857476c4961656f434d5f6b63423064666a6d497858496c516651');

            if (!$clientId || !$clientSecret) {
                return redirect('/')->with('auth_error', 'Google Client ID not configured.');
            }

            $isHttps = $request->secure() || $request->header('X-Forwarded-Proto') === 'https' || str_contains($request->getHost(), 'vercel.app');
            $scheme = $isHttps ? 'https://' : 'http://';
            $baseUrl = rtrim($scheme . $request->getHttpHost() . ($request->getBaseUrl() ?: ''), '/');
            $redirectUrl = $baseUrl . '/auth/google/callback';

            config([
                'services.google.client_id' => $clientId,
                'services.google.client_secret' => $clientSecret,
                'services.google.redirect' => $redirectUrl,
            ]);

            $guzzle = new \GuzzleHttp\Client([
                'verify' => false,
                'timeout' => 25,
            ]);

            /** @var \Laravel\Socialite\Two\GoogleProvider $provider */
            $provider = Socialite::driver('google');
            $provider->setHttpClient($guzzle);
            $provider->stateless();
            $provider->redirectUrl($redirectUrl);

            $googleUser = $provider->user();

            $email = strtolower(trim($googleUser->getEmail()));
            $name = $googleUser->getName() ?: explode('@', $email)[0];
            $googleId = $googleUser->getId();
            $avatar = $googleUser->getAvatar();

            $user = User::where('email', $email)->orWhere('google_id', $googleId)->first();

            $accepted = $request->session()->pull('google_signup_consent', false);
            if (!$user && !$accepted) {
                return redirect('/')->with('auth_error', 'Create an account and agree to the Terms & Conditions first.');
            }
            if (!$user) {
                // Auto-register new farmer account with Google
                $user = User::create([
                    'name' => $name,
                    'email' => $email,
                    'password' => Hash::make(Str::random(24)),
                    'role' => 'farmer',
                    'location' => 'Registered via Google Account',
                    'google_id' => $googleId,
                    'avatar' => $avatar ?: null,
                ]);
            } else {
                $user->google_id = $googleId;
                if ($avatar && !$user->avatar && !$user->avatar_data) {
                    $user->avatar = $avatar;
                }
                $user->save();
            }

            Auth::guard('web')->login($user);
            if ($request->hasSession()) {
                $request->session()->regenerate();
            }

            $authToken = $user->createToken('auth_token')->plainTextToken;

            $formattedUser = $this->formatUser($user);
            $userPayload = base64_encode(json_encode($formattedUser));

            $redirectHome = $baseUrl . '/?auth_token=' . urlencode($authToken) . '&auth_user=' . urlencode($userPayload) . '&google_login=1';

            return redirect($redirectHome)
                ->with('google_login_success', true)
                ->with('auth_token', $authToken);
        } catch (\Throwable $e) {
            Log::error('Google Socialite error: ' . $e->getMessage());
            error_log('Google Socialite error: ' . $e->getMessage());
            $isHttps = $request->secure() || $request->header('X-Forwarded-Proto') === 'https' || str_contains($request->getHost(), 'vercel.app');
            $scheme = $isHttps ? 'https://' : 'http://';
            $baseUrl = rtrim($scheme . $request->getHttpHost() . ($request->getBaseUrl() ?: ''), '/');
            return redirect($baseUrl . '/?auth_error=' . urlencode($e->getMessage()))
                ->with('auth_error', 'Failed to authenticate with Google: ' . $e->getMessage());
        }
    }

    public function googleLogin(Request $request): JsonResponse
    {
        $request->validate([
            'id_token' => 'nullable|string|max:10000',
            'credential' => 'nullable|string|max:10000',
            'mode' => 'nullable|in:login,register',
        ]);
        $idToken = $request->input('id_token') ?: $request->input('credential');
        if (!$idToken) {
            return response()->json(['success' => false, 'message' => 'Please sign in using the Google account button.'], 422);
        }
        try {
            $payload = app(\App\Services\GoogleIdTokenVerifier::class)->verify($idToken);
        } catch (\Throwable $e) {
            return response()->json(['success' => false, 'message' => 'Google sign-in could not be verified. Please try again.'], 401);
        }
        $email = strtolower(trim($payload['email']));
        $name = trim($payload['name'] ?? '');
        $googleId = $payload['sub'];
        $avatar = $payload['picture'] ?? '';

        if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return response()->json([
                'success' => false,
                'message' => 'Pakilagay ang inyong valid na Google/Gmail account.',
            ], 422);
        }

        if (!str_ends_with($email, '@gmail.com')) {
            return response()->json([
                'success' => false,
                'message' => 'Tanging mga Google Account (@gmail.com) lamang ang pinapayagan.',
            ], 422);
        }

        if (!$name) {
            $name = explode('@', $email)[0];
        }

        $mode = $request->input('mode', 'login'); // 'login' or 'register'
        $user = User::where('email', $email)->first();

        if ($mode === 'register') {
            $request->validate(['terms_accepted' => 'accepted']);
            if ($user) {
                return response()->json([
                    'success' => false,
                    'message' => 'Ang Google account na ito (' . $email . ') ay rehistrado na. Mangyaring mag-log in na lamang.',
                ], 422);
            }

            $user = User::create([
                'name' => $name,
                'email' => $email,
                'password' => Str::random(16),
                'role' => 'farmer',
                'location' => 'Registered via Google Account',
                'google_id' => $googleId,
                'avatar' => $avatar ?: null,
            ]);

            return response()->json([
                'success' => true,
                'requires_login' => true,
                'email' => $email,
                'message' => 'Account has been created successfully! Please sign in with Continue with Google or your credentials.',
            ], 201);
        } else {
            // Login mode: Disallow login if not registered in the database
            if (!$user) {
                return response()->json([
                    'success' => false,
                    'message' => 'Walang account na nakarehistro para sa Google account na ito (' . $email . '). Mangyaring gumawa muna ng account o mag-register bago mag-log in.',
                ], 404);
            }

            $user->google_id = $googleId;
            if ($avatar && !$user->avatar_data && !$user->avatar) {
                $user->avatar = $avatar;
            }
            $user->save();
        }

        if ($request->hasSession()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
        }

        $token = $user->createToken('auth_token')->plainTextToken;

        return response()->json([
            'success' => true,
            'user' => $this->formatUser($user),
            'token' => $token,
            'message' => 'Matagumpay na nakapag-sign in gamit ang iyong Google Account!',
        ]);
    }

    public function googleAccounts(): JsonResponse
    {
        return response()->json([
            'success' => true,
            // Account selection belongs to Google's verified account chooser.
            'accounts' => [],
        ]);
    }

    private function formatUser(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'role_label' => match($user->role) {
                'farmer' => 'Rice Farmer',
                'agri_worker' => 'Agricultural Extension Worker',
                'admin' => 'Administrator / Researcher',
                default => ucfirst($user->role),
            },
            'location' => $user->location ?: 'Not specified',
            'phone' => $user->phone,
            'avatar' => $user->avatar,
            // Inline the compact private profile image for the signed-in user so
            // the UI does not depend on a second image request after an upload.
            'avatar_url' => $user->avatar_data
                ? 'data:image/jpeg;base64,' . $user->avatar_data
                : $user->avatar_url,
            'created_at' => $user->created_at ? $user->created_at->format('M j, Y') : 'N/A',
        ];
    }
}
