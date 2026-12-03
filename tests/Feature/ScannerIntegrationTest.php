<?php

use Illuminate\Http\UploadedFile;

it('runs a real keyboard image through the guest upload scanner', function () {
    $image = new UploadedFile(base_path('inference/challenges/laptop_keyboard_from_scan.jpg'),
        'keyboard.jpg', 'image/jpeg', null, true);
    $this->post('/api/v1/rice-detector/upload', ['guest_mode' => '1', 'image' => $image],
        ['Accept' => 'application/json'])->assertOk()
        ->assertJsonPath('recognized', false)->assertJsonPath('reason', 'not_rice_leaf')
        ->assertJsonPath('saved', false)->assertJsonPath('rice_leaf_validated', false);
})->skip(fn () => getenv('ORYZATIX_SCANNER_INTEGRATION') !== '1', 'Enable when the Python scanner runtime is installed.');

it('returns the deployed disease label without assigning a severity to a guest photo', function () {
    $image = new UploadedFile(public_path('images/diseases/sheath_blight.jpg'),
        'rice.jpg', 'image/jpeg', null, true);
    $this->post('/api/v1/rice-detector/upload', ['guest_mode' => '1', 'image' => $image],
        ['Accept' => 'application/json'])->assertOk()
        ->assertJsonPath('recognized', true)->assertJsonPath('rice_leaf_validated', true)
        ->assertJsonPath('saved', false)->assertJsonPath('scan.disease_key', 'sheath_blight')
        ->assertJsonPath('scan.analysis_source', 'mobilenet_v2')
        ->assertJsonPath('scan.severity', 'unassessed')->assertJsonPath('scan.severity_status', 'unassessed')
        ->assertJsonPath('scan.affected_percentage', null)->assertJsonPath('scan.severity_model_version', null);
})->skip(fn () => getenv('ORYZATIX_SCANNER_INTEGRATION') !== '1', 'Enable when the Python scanner runtime is installed.');

it('fails closed when an administrator selects an invalid scanner release', function () {
    config(['services.scanner_release' => 'invalid']);
    $image = new UploadedFile(base_path('inference/challenges/laptop_keyboard_from_scan.jpg'),
        'keyboard.jpg', 'image/jpeg', null, true);
    $this->post('/api/v1/rice-detector/upload', ['guest_mode' => '1', 'image' => $image],
        ['Accept' => 'application/json'])->assertStatus(503)
        ->assertJsonPath('reason', 'model_unavailable')->assertJsonPath('recognized', false)
        ->assertJsonPath('saved', false);
})->skip(fn () => getenv('ORYZATIX_SCANNER_INTEGRATION') !== '1', 'Enable when the Python scanner runtime is installed.');
