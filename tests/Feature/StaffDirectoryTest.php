<?php

use App\Models\User;
use Laravel\Sanctum\Sanctum;

it('lists only extension staff with their contact details for a signed-in farmer', function () {
    User::factory()->create(['name' => 'Ana Staff', 'role' => 'agri_worker', 'email' => 'ana@gmail.com',
        'phone' => '0917 123 4567', 'location' => 'Roxas']);
    User::factory()->create(['role' => 'admin']);
    $farmer = User::factory()->create(['role' => 'farmer']);
    Sanctum::actingAs($farmer);

    $staff = $this->getJson('/api/v1/extension-staff')->assertOk()->json('data.staff');

    expect($staff)->toHaveCount(1)
        ->and($staff[0])->toMatchArray(['name' => 'Ana Staff', 'email' => 'ana@gmail.com',
            'phone' => '0917 123 4567', 'location' => 'Roxas'])
        ->and($staff[0])->not->toHaveKey('password');
});

it('keeps the staff list behind sign-in', function () {
    $this->getJson('/api/v1/extension-staff')->assertUnauthorized();
});

it('lets staff save, change and clear their phone number', function () {
    $staff = User::factory()->create(['role' => 'agri_worker']);
    Sanctum::actingAs($staff);

    $this->postJson('/api/v1/auth/profile', ['phone' => '+63 917 123 4567'])
        ->assertOk()->assertJsonPath('user.phone', '+63 917 123 4567');
    $this->postJson('/api/v1/auth/profile', ['phone' => 'call me'])->assertUnprocessable();
    $this->postJson('/api/v1/auth/profile', ['phone' => ''])->assertOk();

    expect($staff->fresh()->phone)->toBeNull();
});

it('requires a phone number when an admin creates an extension staff account', function () {
    Sanctum::actingAs(User::factory()->create(['role' => 'admin']));
    $account = ['name' => 'New Staff', 'email' => 'new.staff@gmail.com', 'password' => 'secret12', 'role' => 'agri_worker'];

    $this->postJson('/api/v1/admin/users', $account)->assertUnprocessable()->assertJsonValidationErrors('phone');
    $this->postJson('/api/v1/admin/users', $account + ['phone' => '0917 123 4567'])
        ->assertCreated()->assertJsonPath('user.phone', '0917 123 4567');
    $this->postJson('/api/v1/admin/users', ['name' => 'New Farmer', 'email' => 'new.farmer@gmail.com',
        'password' => 'secret12', 'role' => 'farmer'])->assertCreated();
});

it('lets an admin set a phone number on an account', function () {
    $admin = User::factory()->create(['role' => 'admin']);
    $staff = User::factory()->create(['role' => 'agri_worker']);
    Sanctum::actingAs($admin);

    $this->putJson('/api/v1/admin/users/'.$staff->id, ['phone' => '0918 555 0000'])
        ->assertOk()->assertJsonPath('user.phone', '0918 555 0000');
});
