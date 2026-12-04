<?php

namespace App\Http\Controllers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class NarrationController extends Controller
{
    /** Short code for why ElevenLabs did not read, such as quota_exceeded. */
    private ?string $elevenLabsReason = null;

    public function synthesize(Request $request)
    {
        $data = $request->validate([
            'text' => ['required', 'string', 'max:1800'],
            'language' => ['required', 'in:english,tagalog'],
        ]);

        // ElevenLabs reads first; Azure stays as the backup when it is configured.
        $audio = $this->elevenLabsAudio(trim($data['text']), $data['language']);
        if ($audio !== null) {
            return response($audio, 200, [
                'Content-Type' => 'audio/mpeg',
                'Cache-Control' => 'private, no-store',
                'X-Content-Type-Options' => 'nosniff',
            ]);
        }

        $apiKey = trim((string) config('services.azure_speech.key'));
        $region = strtolower(trim((string) config('services.azure_speech.region')));
        if ($apiKey === '' || !preg_match('/^[a-z0-9-]+$/', $region)) {
            return response()->json([
                'success' => false,
                'message' => 'The online narrator is not configured.',
                'reason' => $this->elevenLabsReason,
            ], 503);
        }

        $language = $data['language'] === 'tagalog' ? 'tagalog' : 'english';
        $locale = $language === 'tagalog' ? 'fil-PH' : 'en-PH';
        $voice = trim((string) config(
            $language === 'tagalog' ? 'services.azure_speech.voice_tagalog' : 'services.azure_speech.voice_english'
        ));
        if ($voice === '') {
            return response()->json([
                'success' => false,
                'message' => 'The online narrator is not configured.',
                'reason' => $this->elevenLabsReason,
            ], 503);
        }

        $escapedLocale = htmlspecialchars($locale, ENT_QUOTES | ENT_XML1, 'UTF-8');
        $escapedVoice = htmlspecialchars($voice, ENT_QUOTES | ENT_XML1, 'UTF-8');
        $escapedText = htmlspecialchars(trim($data['text']), ENT_QUOTES | ENT_XML1, 'UTF-8');
        $spokenText = preg_replace('/([!?;])\s+/u', '$1<break time="180ms"/> ', $escapedText) ?? $escapedText;
        $ssml = "<speak version=\"1.0\" xml:lang=\"{$escapedLocale}\"><voice xml:lang=\"{$escapedLocale}\" name=\"{$escapedVoice}\"><prosody rate=\"-2%\">{$spokenText}</prosody></voice></speak>";

        try {
            $response = Http::withHeaders([
                'Ocp-Apim-Subscription-Key' => $apiKey,
                'Content-Type' => 'application/ssml+xml',
                'X-Microsoft-OutputFormat' => 'audio-24khz-160kbitrate-mono-mp3',
                'User-Agent' => 'Oryzatix',
            ])
                ->accept('audio/mpeg')
                ->connectTimeout(10)
                ->timeout(45)
                ->withBody($ssml, 'application/ssml+xml')
                ->post("https://{$region}.tts.speech.microsoft.com/cognitiveservices/v1");
        } catch (ConnectionException $exception) {
            Log::warning('Azure Speech narration request could not connect.', [
                'exception' => $exception::class,
            ]);

            return response()->json([
                'success' => false,
                'message' => 'The online narrator is temporarily unavailable.',
            ], 502);
        }

        if (!$response->successful() || $response->body() === '') {
            Log::warning('Azure Speech narration request failed.', [
                'status' => $response->status(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'The online narrator could not generate audio.',
            ], 502);
        }

        return response($response->body(), 200, [
            'Content-Type' => $response->header('Content-Type', 'audio/mpeg'),
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function elevenLabsAudio(string $text, string $language): ?string
    {
        $apiKey = trim((string) config('services.elevenlabs.api_key'));
        $voice = trim((string) config("services.elevenlabs.voice_{$language}"));
        if ($apiKey === '' || !preg_match('/^[A-Za-z0-9]+$/', $voice)) {
            $this->elevenLabsReason = 'no_key';

            return null;
        }

        try {
            $response = Http::withHeaders(['xi-api-key' => $apiKey])
                ->accept('audio/mpeg')
                ->connectTimeout(10)
                ->timeout(45)
                ->post("https://api.elevenlabs.io/v1/text-to-speech/{$voice}?output_format=mp3_44100_128", [
                    'text' => $text,
                    'model_id' => config('services.elevenlabs.model'),
                    'language_code' => $language === 'tagalog' ? 'fil' : 'en',
                ]);
        } catch (ConnectionException $exception) {
            Log::warning('ElevenLabs narration request could not connect.', ['exception' => $exception::class]);
            $this->elevenLabsReason = 'no_connection';

            return null;
        }

        if (!$response->successful() || $response->body() === '') {
            // 401: key or credits, 402: the voice needs a paid plan, 429: too many requests.
            $detail = $response->json('detail.status') ?? $response->json('detail.code');
            $code = is_string($detail) && preg_match('/^[a-z_]{1,60}$/', $detail) ? $detail : 'unknown';
            $this->elevenLabsReason = $response->status() . ' ' . $code;
            Log::warning('ElevenLabs narration request failed.', ['reason' => $this->elevenLabsReason]);

            return null;
        }

        return $response->body();
    }
}
