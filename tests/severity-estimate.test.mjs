import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { severityFromProbabilities, severityMeasureFromProbabilities, SEVERITY_HASH } from '../resources/js/severity-estimate.js';

function pixels(affected, channelFirst = false, leaf = 1000) {
    const size = 224 * 224;
    const values = new Float32Array(size * 3);
    for (let i = 0; i < size; i++) {
        const tissue = i < affected ? 2 : i < leaf ? 1 : 0;
        values[channelFirst ? tissue * size + i : i * 3 + tissue] = 1;
    }
    return values;
}
test('severity boundaries exclude background in both tensor layouts', () => {
    for (const channelFirst of [false, true]) {
        for (const [affected, expected] of [[250, 'mild'], [251, 'moderate'], [600, 'moderate'], [601, 'severe']]) {
            assert.equal(severityFromProbabilities(pixels(affected, channelFirst), channelFirst), expected);
        }
    }
});
test('the estimate reports the affected share of the leaf inside its level', () => {
    for (const channelFirst of [false, true]) {
        assert.deepEqual(severityMeasureFromProbabilities(pixels(120, channelFirst), channelFirst), { level: 'mild', percentage: 12 });
        assert.deepEqual(severityMeasureFromProbabilities(pixels(251, channelFirst), channelFirst), { level: 'moderate', percentage: 25.1 });
    }
});
test('malformed masks are rejected', () => {
    assert.equal(severityFromProbabilities(new Float32Array(0)), null);
    assert.equal(severityFromProbabilities(null), null);
    const invalid = pixels(250);
    invalid[0] = NaN;
    assert.equal(severityFromProbabilities(invalid), null);
    invalid[0] = 2;
    assert.equal(severityFromProbabilities(invalid), null);
});
test('every valid mask gets a level, even with no visible lesions', () => {
    assert.deepEqual(severityMeasureFromProbabilities(pixels(0)), { level: 'mild', percentage: 0 });
    assert.deepEqual(severityMeasureFromProbabilities(pixels(1, false, 10)), { level: 'mild', percentage: 10 });
    assert.deepEqual(severityMeasureFromProbabilities(pixels(0, false, 0)), { level: 'mild', percentage: 0 });
});
test('unclear boundary pixels no longer block a level in either tensor layout', () => {
    for (const channelFirst of [false, true]) {
        for (const [affected, expected] of [[100, 'mild'], [250, 'mild'], [600, 'moderate'], [800, 'severe']]) {
            const mask = pixels(affected, channelFirst);
            for (let pixel = 1000; pixel < 1100; pixel++) {
                [0.25, 0.25, 0.5].forEach((value, tissue) => {
                    mask[channelFirst ? tissue * 224 * 224 + pixel : pixel * 3 + tissue] = value;
                });
            }
            assert.equal(severityFromProbabilities(mask, channelFirst), expected);
        }
    }
});
test('packaged model matches the pinned browser/server artifact', async () => {
    const model = await readFile(new URL('../oryzatix_app/assets/models/severity_experimental_v1.tflite', import.meta.url));
    assert.equal(createHash('sha256').update(model).digest('hex'), SEVERITY_HASH);
    const metadata = JSON.parse(await readFile(new URL('../oryzatix_app/assets/models/severity_experimental_v1.json', import.meta.url)));
    assert.equal(metadata.status, 'experimental_unvalidated');
    assert.equal(metadata.actual_severity_accuracy, null);
    assert.equal(metadata.model_sha256, SEVERITY_HASH);
});
