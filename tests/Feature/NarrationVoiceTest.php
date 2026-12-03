<?php

use Illuminate\Support\Facades\Http;

beforeEach(function () {
    config(['services.elevenlabs.api_key' => 'test-key', 'services.elevenlabs.voice_english' => 'voiceEn',
        'services.elevenlabs.voice_tagalog' => 'voiceTl', 'services.azure_speech.key' => null]);
    Http::preventStrayRequests();
});

it('reads messages with the ElevenLabs voice for each language', function (string $language, string $voice, string $code) {
    Http::fake(['api.elevenlabs.io/*' => Http::response('eleven audio', 200, ['Content-Type' => 'audio/mpeg'])]);
    $audio = $this->postJson('/api/v1/consultation/narrate', ['text' => 'Palay', 'language' => $language])
        ->assertOk()->assertHeader('Content-Type', 'audio/mpeg');
    expect($audio->getContent())->toBe('eleven audio');
    Http::assertSent(fn ($r) => str_contains($r->url(), "/text-to-speech/{$voice}?") && $r['language_code'] === $code
        && $r['text'] === 'Palay' && $r->hasHeader('xi-api-key', 'test-key'));
})->with([['english', 'voiceEn', 'en'], ['tagalog', 'voiceTl', 'fil']]);

it('uses Azure when ElevenLabs refuses', function () {
    config(['services.azure_speech.key' => 'azure', 'services.azure_speech.region' => 'eastus']);
    Http::fake(['api.elevenlabs.io/*' => Http::response('{}', 401),
        '*tts.speech.microsoft.com/*' => Http::response('azure audio', 200, ['Content-Type' => 'audio/mpeg'])]);
    expect($this->postJson('/api/v1/consultation/narrate', ['text' => 'Rice', 'language' => 'english'])->assertOk()->getContent())
        ->toBe('azure audio');
});

it('lets the device voice take over when no online voice works', function () {
    Http::fake(['api.elevenlabs.io/*' => Http::response('{}', 402)]);
    $this->postJson('/api/v1/consultation/narrate', ['text' => 'Rice', 'language' => 'english'])->assertStatus(503);
});
