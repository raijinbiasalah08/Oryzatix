import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { getScanSeverity, getScanTreatments, scanSeverityLabel, severityLineWidth, severityReadout } from '../resources/js/utils/diseases.js';

const saved = {
    disease_key: 'blast', severity: 'severe',
    treatments: { chemical: [{ name: 'Previously saved recommendation' }], organic: [] },
};

test('unknown provenance never supplies a level or a saved treatment', () => {
    for (const status of [undefined, 'unassessed', 'unknown']) {
        const scan = { ...saved, severity_status: status, affected_percentage: 90 };
        const severity = getScanSeverity(scan);
        assert.equal(scanSeverityLabel(severity, 'english'), 'Not assessed');
        assert.deepEqual(getScanTreatments(scan, severity), { chemical: [], organic: [] });
    }
});

test('an estimated severity displays the level in both languages and withholds treatment', () => {
    const scan = { ...saved, severity_status: 'model_estimated', severity: 'mild', affected_percentage: 90 };
    const severity = getScanSeverity(scan);
    assert.equal(scanSeverityLabel(severity, 'english'), 'Mild');
    assert.equal(scanSeverityLabel(severity, 'tagalog'), 'Bahagya');
    assert.deepEqual(getScanTreatments(scan, severity), { chemical: [], organic: [] });
});

test('recorded user and expert assessments retain their origin and matching guidance', () => {
    const user = { ...saved, severity_source: 'user_assessed', affected_percentage: 5 };
    assert.deepEqual(getScanSeverity(user), { level: 'severe', source: 'user_assessed' });
    assert.deepEqual(getScanTreatments(user, getScanSeverity(user)), user.treatments);
    const expert = { disease_key: 'blb', severity_status: 'expert_validated', affected_percentage: 45 };
    assert.deepEqual(getScanSeverity(expert), { level: 'moderate', source: 'expert_validated', percentage: 45 });
    assert.equal(getScanSeverity({ ...expert, affected_percentage: ' ' }).level, 'unassessed');
});

test('the readout and line follow the estimated percentage, else the level range', () => {
    const estimate = getScanSeverity({ ...saved, severity_status: 'model_estimated', severity: 'mild', severity_percentage: 12.4 });
    assert.equal(severityReadout(estimate, 'english'), 'Mild · about 12%');
    assert.equal(severityReadout(estimate, 'tagalog'), 'Bahagya · mga 12%');
    assert.equal(severityLineWidth(estimate), 12.4);
    // A percentage outside the reported level is ignored rather than contradicting it.
    const mismatch = getScanSeverity({ ...saved, severity_status: 'model_estimated', severity: 'mild', severity_percentage: 70 });
    assert.equal(severityReadout(mismatch, 'english'), 'Mild · up to 25%');
    assert.equal(severityLineWidth(mismatch), 25);
    const manual = getScanSeverity({ ...saved, severity_source: 'user_assessed', severity_percentage: 70 });
    assert.equal(severityReadout(manual, 'english'), 'Severe · over 60%');
    assert.equal(severityLineWidth(getScanSeverity({ disease_key: 'blb', severity_status: 'expert_validated', affected_percentage: 38 })), 38);
});

test('legacy healthy labels are recognized without classifying an unhealthy label as healthy', () => {
    assert.equal(getScanSeverity({ disease: 'Healthy Rice Leaf' }).level, 'healthy');
    assert.equal(getScanSeverity({ disease: 'Not Healthy Leaf', severity: 'healthy' }).level, 'unassessed');
    assert.equal(getScanSeverity({ ...saved, severity: 'healthy' }).level, 'unassessed');
});

test('the dashboard and history show plain severity levels and withhold cached stage-specific treatment', () => {
    const readout = {};
    const treatmentList = {};
    const page = vm.createContext({
        window: { addEventListener() {} },
        document: {
            addEventListener() {},
            querySelector: () => null,
            getElementById: id => ({ resultSeverityReadout: readout, resultTreatmentItemsList: treatmentList })[id],
        },
    });
    const script = readFileSync(new URL('../public/js/rice-detector.js', import.meta.url), 'utf8');
    vm.runInContext(script, page);
    const scan = { ...saved, severity_status: 'model_estimated' };
    page.updateSeverityReadout(scan, 'english');
    assert.equal(readout.textContent, 'Severe · over 60%');
    page.updateSeverityReadout({ ...scan, severity: 'mild' }, 'tagalog');
    assert.equal(readout.textContent, 'Bahagya · hanggang 25%');
    page.updateSeverityReadout({ disease_key: 'blb', severity_status: 'expert_validated', affected_percentage: 38.4 }, 'english');
    assert.equal(readout.textContent, 'Moderate · 38%');
    page.updateSeverityReadout({ ...scan, severity: 'mild', severity_percentage: 11 }, 'english');
    assert.equal(readout.textContent, 'Mild · about 11%');
    page.updateSeverityReadout({ ...scan, severity: 'mild', severity_percentage: 0.3 }, 'tagalog');
    assert.equal(readout.textContent, 'Bahagya · mga 1%');
    for (const [level, label] of [['mild', 'Mild'], ['moderate', 'Moderate'], ['severe', 'Severe']]) {
        assert.equal(page.scanSeverityLabel({ ...scan, severity: level, severity_label: label + ' (experimental estimate)' }), label);
    }
    for (const disease_key of ['blast', 'blb', 'brown_spot', 'tungro', 'sheath_blight']) {
        for (const [lang, confirm] of [['english', /confirm the disease and severity/], ['tagalog', /Ipakumpirma sa isang agriculturist/]]) {
            page.renderResultTreatments({ ...scan, disease_key }, lang);
            assert.match(treatmentList.innerHTML, confirm);
            assert.equal(treatmentList.innerHTML.match(/class="result-care-item"/g).length, 3);
            assert.doesNotMatch(treatmentList.innerHTML, /Previously saved recommendation|\d\s*(g|ml|kg|ppm|%)|dosage|undefined/i);
        }
    }
    page.renderResultTreatments({ ...scan, disease_key: 'unknown' }, 'english');
    assert.match(treatmentList.textContent, /confirm the disease and severity/);
    assert.equal(page.canUseSeverityForGuidance({ ...saved, severity_source: 'user_assessed' }), true);
    assert.equal(page.scanSeverityLabel(saved), 'Not assessed');
});
