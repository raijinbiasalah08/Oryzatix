<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;

/** Lets farmers find and contact their agricultural extension staff. */
class StaffDirectoryController extends Controller
{
    public function index(): JsonResponse
    {
        $staff = User::query()
            ->where('role', 'agri_worker')
            ->orderBy('name')
            ->get()
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone,
                'location' => $user->location,
                'avatar_url' => $user->avatar_url,
            ])
            ->values();

        return response()->json(['success' => true, 'data' => ['staff' => $staff]]);
    }
}
