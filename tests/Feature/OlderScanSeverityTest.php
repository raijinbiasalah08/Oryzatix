<?php

use App\Models\RiceScan;
use App\Models\User;

function photoScan(array $attributes): RiceScan
{
    $photo = 'data:image/jpeg;base64,'.base64_encode(file_get_contents(public_path('images/diseases/sheath_blight.jpg')));
    return RiceScan::create($attributes + ['user_id' => User::factory()->create()->id, 'image_path' => 'scans/old.jpg',
        'image_data' => $photo, 'disease_name' => 'Sheath Blight', 'confidence' => 90]);
}

it('adds the photo estimate to older scans but never replaces a farmer level', function () {
    $estimated = photoScan(['severity' => 'moderate', 'severity_source' => 'model_estimated']);
    $unassessed = photoScan(['severity' => 'unassessed']);
    $farmer = photoScan(['severity' => 'severe', 'severity_source' => 'user_assessed']);
    $healthy = photoScan(['severity' => 'healthy', 'disease_name' => 'Healthy Rice Leaf']);

    $this->artisan('scans:estimate-severity')->assertSuccessful();

    expect($estimated->fresh()->severity_percentage)->toBe(28.3)
        ->and($unassessed->fresh()->only('severity', 'severity_source', 'severity_percentage'))
        ->toBe(['severity' => 'moderate', 'severity_source' => 'model_estimated', 'severity_percentage' => 28.3])
        ->and($farmer->fresh()->only('severity', 'severity_source', 'severity_percentage'))
        ->toBe(['severity' => 'severe', 'severity_source' => 'user_assessed', 'severity_percentage' => null])
        ->and($healthy->fresh()->severity_percentage)->toBeNull();

    // A second run changes nothing.
    $this->artisan('scans:estimate-severity')->expectsOutputToContain('added to 0 older scans')->assertSuccessful();
})->skip(fn () => getenv('ORYZATIX_SCANNER_INTEGRATION') !== '1', 'Enable when the Python scanner runtime is installed.');

it('keeps an older estimate without a percentage when the photo now gives a different level', function () {
    $scan = photoScan(['severity' => 'mild', 'severity_source' => 'model_estimated']);
    $this->artisan('scans:estimate-severity')->assertSuccessful();
    expect($scan->fresh()->only('severity', 'severity_percentage'))->toBe(['severity' => 'mild', 'severity_percentage' => null]);
})->skip(fn () => getenv('ORYZATIX_SCANNER_INTEGRATION') !== '1', 'Enable when the Python scanner runtime is installed.');
