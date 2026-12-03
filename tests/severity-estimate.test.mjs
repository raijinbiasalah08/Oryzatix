import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateSeverity } from '../resources/js/severity-estimate.js';

test('the legacy offline API leaves severity unassessed across disease keys', async () => {
    for (const key of ['blb', 'blast', 'brown_spot', 'sheath_blight', 'tungro', 'healthy', 'unknown']) {
        assert.equal(await estimateSeverity(null, key), null);
    }
});
