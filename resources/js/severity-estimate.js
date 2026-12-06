export const SEVERITY_VERSION = 'severity_experimental_v1';
export const SEVERITY_HASH = '4d6bfd0e5d5b1120d25b4e46f31284e5c94992ffdd5e212c3c14decdc0eead3c';

function levelForFraction(fraction) {
    return fraction <= 0.25 ? 'mild' : fraction <= 0.60 ? 'moderate' : 'severe';
}

export function severityFromProbabilities(values, channelFirst = false) {
    return severityMeasureFromProbabilities(values, channelFirst)?.level ?? null;
}

// Level plus the estimated percent of the leaf affected (experimental, not expert-validated).
export function severityMeasureFromProbabilities(values, channelFirst = false) {
    const pixels = 224 * 224;
    if (values?.length !== pixels * 3) return null;
    let leaf = 0;
    let affected = 0;
    for (let pixel = 0; pixel < pixels; pixel++) {
        const offset = channelFirst ? pixel : pixel * 3;
        const background = values[offset];
        const unaffected = values[channelFirst ? pixels + pixel : offset + 1];
        const symptomatic = values[channelFirst ? 2 * pixels + pixel : offset + 2];
        if (!Number.isFinite(background) || background < 0 || background > 1 ||
            !Number.isFinite(unaffected) || unaffected < 0 || unaffected > 1 ||
            !Number.isFinite(symptomatic) || symptomatic < 0 || symptomatic > 1 ||
            Math.abs(background + unaffected + symptomatic - 1) > 0.02) return null;
        if (symptomatic > background + unaffected) {
            affected++;
            leaf++;
        } else if (unaffected > background + symptomatic) {
            leaf++;
        }
    }
    // Every diagnosed scan gets a level: the share of the leaf the mask marks as affected.
    // No visible lesions (or no clear leaf) reads as mild, the lowest level.
    const fraction = leaf ? affected / leaf : 0;
    return { level: levelForFraction(fraction), percentage: Math.round(1000 * fraction) / 10 };
}
