// Ory, the Oryzatix helper, as a small real-time 3D character.
// Builds the model from simple shapes (no model file to download), lights it with a soft
// studio environment, and animates it: hovering, spinning propellers, blinking, looking
// at the pointer, banking while dragged, hopping when tapped and waving to greet.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const COLORS = {
    shell: 0xeef4f6, band: 0x1d6fa8, deep: 0x0f3550, visor: 0x081c28, glow: 0x3ff5ff,
    gold: 0xe6a01a, leaf: 0x3f9a2a, screen: 0x0d6a70, thrust: 0x5ff6ff,
};

function materials() {
    const glossy = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
        color, roughness: 0.28, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.18, ...extra,
    });
    const glow = (color, intensity) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
    return {
        shell: glossy(COLORS.shell, { roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.12 }),
        band: glossy(COLORS.band, { metalness: 0.35, roughness: 0.3 }),
        deep: glossy(COLORS.deep, { metalness: 0.3 }),
        visor: glossy(COLORS.visor, { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04 }),
        glow: glow(COLORS.glow, 2.2),
        frame: glow(0x52f6ff, 1.4),
        gold: glossy(COLORS.gold, { roughness: 0.45, clearcoat: 0.3 }),
        leaf: glossy(COLORS.leaf, { roughness: 0.55, clearcoat: 0.2 }),
        screen: glow(COLORS.screen, 0.55),
        bars: glow(0x7dffb0, 1.1),
        thrust: new THREE.MeshBasicMaterial({ color: COLORS.thrust, transparent: true, opacity: 0.55, depthWrite: false }),
        blade: new THREE.MeshStandardMaterial({ color: 0xdff3fb, transparent: true, opacity: 0.85, roughness: 0.3 }),
        blur: new THREE.MeshBasicMaterial({ color: 0xbfe6f5, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
        halo: new THREE.SpriteMaterial({ map: haloTexture(), color: COLORS.glow, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
        groundShadow: new THREE.MeshBasicMaterial({ map: haloTexture(), color: 0x1f2a14, transparent: true, opacity: 0.32, depthWrite: false }),
    };
}

// A soft round gradient, used for glow halos and the ground shadow.
let sharedHalo = null;
function haloTexture() {
    if (sharedHalo) return sharedHalo;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    sharedHalo = new THREE.CanvasTexture(canvas);
    sharedHalo.colorSpace = THREE.SRGBColorSpace;
    return sharedHalo;
}

// Ink outline: draw each solid part again, back faces only, pushed out along its normals.
const OUTLINE_VERTEX = `
uniform float thickness;
uniform vec2 resolution;
void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize(normalMatrix * normal);
    vec2 offset = normalize((projectionMatrix * vec4(viewNormal, 0.0)).xy + 1e-6);
    clip.xy += offset * thickness * 2.0 / resolution * clip.w;
    gl_Position = clip;
}`;

function addOutlines(root, uniforms) {
    const material = new THREE.ShaderMaterial({
        uniforms, vertexShader: OUTLINE_VERTEX,
        // Pure black, like the ink lines of the 2D drawing.
        fragmentShader: 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }',
        side: THREE.BackSide,
    });
    const solids = [];
    root.traverse(mesh => {
        // Tiny parts (rice grains, fingers) read fine without their own outline and would
        // otherwise double the drawing work.
        if (!mesh.isMesh || mesh.userData.noOutline) return;
        // Propeller blades are see-through but still get a line, as in the drawing.
        // Glowing parts (eyes, screen) stay line-free. Every standard material has an
        // emissive intensity of 1, so check for a glow colour instead.
        const glowing = mesh.material.emissive && mesh.material.emissive.getHex() !== 0;
        const solid = !mesh.material.transparent && !glowing;
        if (solid || mesh.userData.outline) solids.push(mesh);
    });
    for (const mesh of solids) {
        const outline = new THREE.Mesh(mesh.geometry, material);
        outline.renderOrder = -1;
        mesh.add(outline);
    }
}

function buildOry(outline) {
    const m = materials();
    const sphere = new THREE.SphereGeometry(1, 64, 44);
    // Small parts use lighter shapes: they are only a few pixels across.
    const grainGeometry = new THREE.SphereGeometry(1, 14, 10);
    const fingerGeometry = new THREE.CapsuleGeometry(0.052, 0.09, 4, 10);
    const add = (parent, geometry, material, [x, y, z] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1]) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.scale.set(sx, sy, sz);
        parent.add(mesh);
        return mesh;
    };
    const halo = (parent, [x, y, z], size, opacity = 0.5) => {
        const sprite = new THREE.Sprite(m.halo.clone());
        sprite.material.opacity = opacity;
        sprite.position.set(x, y, z);
        sprite.scale.setScalar(size);
        parent.add(sprite);
        return sprite;
    };
    const tube = (parent, points, radius, material) => add(parent,
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 40, radius, 14, false), material);

    const root = new THREE.Group();           // whole character: hover, bank, hop
    const body = new THREE.Group();           // torso and arms
    const head = new THREE.Group();           // turns to look at the pointer
    root.add(body, head);
    head.position.y = 0.5;

    // ── Head: round white shell, blue band, dark glossy visor with a glowing face ──
    add(head, sphere, m.shell, [0, 0, 0], [1.02, 0.9, 0.95]);
    add(head, sphere, m.band, [0, -0.04, 0.47], [0.8, 0.6, 0.5]);
    add(head, sphere, m.visor, [0, -0.04, 0.52], [0.74, 0.54, 0.47]);
    const face = new THREE.Group();
    face.position.set(0, -0.04, 0.99);
    head.add(face);
    const eyes = [];
    for (const side of [-1, 1]) {
        // Happy arched eyes, like the drawing.
        const eye = new THREE.Group();
        eye.position.set(side * 0.27, 0.08, 0);
        face.add(eye);
        tube(eye, [[-0.13, -0.05, 0], [-0.07, 0.04, 0.005], [0, 0.075, 0.01], [0.07, 0.04, 0.005], [0.13, -0.05, 0]], 0.048, m.glow);
        halo(eye, [0, 0.01, -0.02], 0.5, 0.45);
        eyes.push(eye);
        // Ear pods with a glowing centre.
        const ear = add(head, new THREE.CylinderGeometry(0.21, 0.23, 0.16, 48), m.band, [side * 0.98, -0.04, 0]);
        ear.rotation.z = Math.PI / 2;
        add(head, new THREE.TorusGeometry(0.15, 0.03, 12, 48), m.shell, [side * 1.065, -0.04, 0]).rotation.y = Math.PI / 2;
        add(head, new THREE.CylinderGeometry(0.1, 0.1, 0.18, 32), m.glow, [side * 1.01, -0.04, 0]).rotation.z = Math.PI / 2;
        halo(head, [side * 1.12, -0.04, 0], 0.42, 0.4);
    }
    tube(face, [[-0.15, -0.15, -0.01], [-0.07, -0.22, 0.003], [0, -0.245, 0.01], [0.07, -0.22, 0.003], [0.15, -0.15, -0.01]], 0.036, m.glow);
    halo(face, [0, -0.2, -0.02], 0.45, 0.3);

    // ── Salakot hat with a blue brim band and rice stalks ──
    const hat = new THREE.Group();
    hat.position.set(0, 0.6, -0.04);
    hat.rotation.set(0.12, 0, 0.06);
    head.add(hat);
    const profile = [[0, 0.62], [0.12, 0.6], [0.42, 0.47], [0.8, 0.27], [1.12, 0.09], [1.28, 0.0], [1.32, -0.04]].map(([x, y]) => new THREE.Vector2(x, y));
    add(hat, new THREE.LatheGeometry(profile, 128), new THREE.MeshPhysicalMaterial({
        color: COLORS.shell, roughness: 0.3, clearcoat: 0.7, side: THREE.DoubleSide,
    }));
    add(hat, new THREE.TorusGeometry(1.3, 0.07, 12, 80), m.band, [0, -0.04, 0]).rotation.x = Math.PI / 2;
    add(hat, new THREE.TorusGeometry(0.5, 0.045, 10, 64), m.band, [0, 0.47, 0]).rotation.x = Math.PI / 2;
    add(hat, new THREE.SphereGeometry(0.1, 20, 14), m.band, [0, 0.63, 0]);
    const stalks = [];
    // A rice stalk: a stem that arches over, with grains along the drooping head and a leaf.
    function riceStalk(x, z, lean, height, scale, arcLeft = false) {
        const stalk = new THREE.Group();
        stalk.position.set(x, 0.42, z);
        // Turn the stalk around (not mirror it, which would flip its outline) to arch it left.
        stalk.rotation.set(0, arcLeft ? Math.PI + lean * 0.6 : -lean * 0.6, arcLeft ? -lean : lean);
        stalk.scale.setScalar(scale);
        hat.add(stalk);
        const curve = new THREE.CatmullRomCurve3([
            [0, 0, 0], [0.02, height * 0.55, 0], [0.14, height * 0.95, 0], [0.38, height * 1.02, 0], [0.56, height * 0.78, 0],
        ].map(point => new THREE.Vector3(...point)));
        add(stalk, new THREE.TubeGeometry(curve, 32, 0.026, 8, false), m.gold);
        const up = new THREE.Vector3(0, 1, 0);
        for (let i = 0; i < 18; i++) {
            const t = 0.42 + (i / 17) * 0.58;
            const point = curve.getPoint(t);
            const tangent = curve.getTangent(t);
            const side = i % 2 ? 1 : -1;
            const normal = new THREE.Vector3(-tangent.y, tangent.x, 0).multiplyScalar(side * 0.055);
            const size = 0.9 + 0.2 * Math.sin(i * 2.3);
            const grain = add(stalk, grainGeometry, m.gold, [point.x + normal.x, point.y + normal.y, side * 0.015], [0.04 * size, 0.082 * size, 0.038 * size]);
            grain.userData.noOutline = true;
            grain.quaternion.setFromUnitVectors(up, tangent.clone().add(normal.clone().multiplyScalar(4)).normalize());
        }
        const blade = add(stalk, new THREE.ConeGeometry(0.06, 0.75, 8), m.leaf, [-0.1, height * 0.38, 0.03], [1, 1, 0.35]);
        blade.rotation.z = 0.5;
        stalks.push(stalk);
    }
    riceStalk(-0.3, 0.32, 0.25, 0.6, 0.8, true);
    riceStalk(0.25, 0.0, -0.05, 0.85, 1.05);
    riceStalk(0.42, 0.22, -0.35, 0.7, 0.85);

    // ── Drone arms and propellers on both sides of the hat ──
    const rotors = [];
    for (const side of [-1, 1]) {
        tube(hat, [[side * 0.75, 0.3, -0.1], [side * 1.15, 0.45, -0.15], [side * 1.45, 0.48, -0.18]], 0.06, m.deep);
        const rotor = new THREE.Group();
        rotor.position.set(side * 1.5, 0.52, -0.18);
        rotor.rotation.set(0.55, 0, side * -0.18);
        hat.add(rotor);
        add(rotor, new THREE.TorusGeometry(0.34, 0.05, 12, 56), m.band).rotation.x = Math.PI / 2;
        add(rotor, new THREE.CylinderGeometry(0.075, 0.09, 0.14, 32), m.deep, [0, -0.05, 0]);
        add(rotor, sphere, m.shell, [0, 0.04, 0], [0.07, 0.05, 0.07]);
        const blades = new THREE.Group();
        rotor.add(blades);
        for (let i = 0; i < 3; i++) {
            const arm = new THREE.Group();
            arm.rotation.y = i * Math.PI * 2 / 3;
            blades.add(arm);
            const blade = add(arm, new RoundedBoxGeometry(0.3, 0.025, 0.1, 2, 0.012), m.blade, [0.16, 0.01, 0]);
            blade.rotation.x = 0.25;
            blade.userData.outline = true;
        }
        const blur = add(rotor, new THREE.CircleGeometry(0.31, 40), m.blur);
        blur.rotation.x = -Math.PI / 2;
        rotors.push({ blades, blur });
    }

    // ── Body: small torso with a rice emblem, a glowing thruster underneath ──
    body.position.y = -0.72;
    body.scale.setScalar(1.22);
    add(body, new THREE.CapsuleGeometry(0.52, 0.12, 10, 32), m.shell, [0, 0, 0], [1.15, 1, 0.9]);
    add(body, new THREE.TorusGeometry(0.55, 0.06, 12, 48), m.band, [0, 0.16, 0], [1.08, 1, 0.86]).rotation.x = Math.PI / 2;
    const emblem = add(body, new RoundedBoxGeometry(0.44, 0.32, 0.08, 3, 0.07), m.deep, [0, -0.04, 0.45]);
    emblem.rotation.x = -0.12;
    const frame = add(body, new RoundedBoxGeometry(0.5, 0.38, 0.05, 3, 0.09), m.gold, [0, -0.04, 0.42]);
    frame.rotation.x = -0.12;
    for (const side of [-1, 0, 1]) {
        for (let k = 0; k < 3; k++) {
            const grain = add(body, grainGeometry, m.gold, [side * (0.07 + k * 0.012), 0.04 - k * 0.055 - (side ? 0.02 : 0), 0.495], [0.026, 0.045, 0.016]);
            grain.userData.noOutline = true;
            grain.rotation.z = -side * (0.5 + k * 0.15);
        }
    }
    add(body, new THREE.CylinderGeometry(0.012, 0.012, 0.2, 8), m.gold, [0, -0.08, 0.495]);
    add(body, new THREE.SphereGeometry(0.26, 24, 16), m.deep, [0, -0.5, 0], [1, 0.55, 1]);
    add(body, new THREE.TorusGeometry(0.2, 0.04, 16, 48), m.glow, [0, -0.56, 0]).rotation.x = Math.PI / 2;
    halo(body, [0, -0.66, 0], 0.7, 0.35);
    const flame = add(body, new THREE.ConeGeometry(0.16, 0.45, 24, 1, true), m.thrust, [0, -0.8, 0]);
    flame.rotation.x = Math.PI;

    // ── Arms: a thumbs-up on the left, the field tablet on the right ──
    const arms = {};
    for (const side of [-1, 1]) {
        const shoulder = new THREE.Group();
        shoulder.position.set(side * 0.6, 0.12, 0.05);
        body.add(shoulder);
        add(shoulder, sphere, m.band, [0, 0, 0], [0.2, 0.2, 0.2]);
        const arm = add(shoulder, new THREE.CapsuleGeometry(0.14, 0.2, 8, 16), m.shell, [side * 0.16, -0.14, 0.14]);
        arm.rotation.z = side * 0.8;
        arm.rotation.x = -0.5;
        const hand = new THREE.Group();
        hand.position.set(side * 0.32, -0.18, 0.38);
        shoulder.add(hand);
        add(hand, new RoundedBoxGeometry(0.34, 0.3, 0.28, 4, 0.12), m.shell);
        add(hand, new THREE.TorusGeometry(0.15, 0.045, 12, 40), m.band, [0, -0.17, -0.02]).rotation.x = Math.PI / 2;
        for (let f = 0; f < 3; f++) {
            const finger = add(hand, fingerGeometry, m.shell, [-0.1 + f * 0.1, 0.02, 0.15]);
            finger.userData.noOutline = true;
            finger.rotation.x = Math.PI / 2;
        }
        arms[side] = { shoulder, hand };
    }
    // Thumbs up (character's right hand, viewer's left).
    const thumb = add(arms[-1].hand, new THREE.CapsuleGeometry(0.075, 0.2, 8, 16), m.shell, [0.05, 0.25, 0.04]);
    thumb.rotation.z = -0.15;
    arms[-1].shoulder.rotation.z = -0.55;
    arms[-1].shoulder.rotation.x = -0.25;
    // Tablet in the other hand.
    const tablet = new THREE.Group();
    tablet.position.set(0.16, 0.26, 0.12);
    tablet.rotation.set(-0.1, -0.5, -0.1);
    tablet.scale.setScalar(1.15);
    arms[1].hand.add(tablet);
    add(tablet, new RoundedBoxGeometry(0.64, 0.52, 0.05, 3, 0.06), m.band);
    add(tablet, new RoundedBoxGeometry(0.57, 0.45, 0.012, 2, 0.04), m.frame, [0, 0, 0.026]);
    add(tablet, new RoundedBoxGeometry(0.53, 0.41, 0.02, 2, 0.03), m.screen, [0, 0, 0.032]);
    halo(tablet, [0, 0, 0.02], 0.95, 0.35);
    tube(tablet, [[-0.02, -0.12, 0.05], [0.08, -0.06, 0.05], [0.16, -0.08, 0.05], [0.26, 0.06, 0.05]], 0.01, m.bars);
    [0.1, 0.16, 0.22, 0.3].forEach((height, i) => add(tablet, new THREE.BoxGeometry(0.06, height, 0.012), m.bars, [0.02 + i * 0.08, -0.16 + height / 2, 0.045]));
    const sprout = add(tablet, sphere, m.leaf, [-0.15, 0.02, 0.045], [0.06, 0.12, 0.012]);
    sprout.rotation.z = -0.6;
    add(tablet, sphere, m.leaf, [-0.08, 0.04, 0.045], [0.05, 0.1, 0.012]).rotation.z = 0.6;
    arms[1].shoulder.rotation.z = 0.35;

    addOutlines(root, outline);
    return { root, body, head, face, eyes, rotors, stalks, flame, arms, thumb, tablet };
}

/**
 * Put a 3D Ory into `host` (an element sized by CSS). Returns a controller, or null when
 * WebGL is unavailable so the caller can keep the flat picture.
 */
export function mountOry3D(host, { interactive = true, reducedMotion = false } = {}) {
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (_) {
        return null;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral tone mapping keeps the white shell white and the blues and golds rich.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const environment = new THREE.PMREMGenerator(renderer);
    scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
    environment.dispose();
    const key = new THREE.DirectionalLight(0xfff4dc, 1.9);
    key.position.set(-2.5, 5, 5);
    key.intensity = 2.2;
    // Two rim lights behind Ory paint bright edges so the outline of the body glows.
    const rimRight = new THREE.DirectionalLight(0xd4fbff, 2.6);
    rimRight.position.set(4, 3, -4);
    const rimLeft = new THREE.DirectionalLight(0xf4ffd8, 1.8);
    rimLeft.position.set(-4, 2, -3);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(2, 0.5, 6);
    scene.add(key, rimRight, rimLeft, fill, new THREE.HemisphereLight(0xf5fff6, 0x7aa38a, 0.75));
    scene.environmentIntensity = 1.25;

    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);


    const outline = { thickness: { value: 2 }, resolution: { value: new THREE.Vector2(1, 1) } };
    const ory = buildOry(outline);
    scene.add(ory.root);
    // Soft light behind Ory so it stands out from any page background.
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0xf9ffe4, transparent: true, opacity: 0.7, depthWrite: false }));
    aura.scale.set(5.2, 5.2, 1);
    aura.position.set(0, 0.2, -2.2);
    aura.renderOrder = -2;
    scene.add(aura);
    // Soft shadow on the ground that shrinks and fades as Ory rises.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: haloTexture(), color: 0x1f2a14, transparent: true, opacity: 0.34, depthWrite: false,
    }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.9;
    ground.scale.set(2.2, 1.1, 1);
    scene.add(ground);

    // Springs: each value chases its target with a little momentum, so motion eases in,
    // overshoots slightly and settles, instead of snapping or sliding linearly.
    const spring = (stiffness, dampingRatio) => ({ x: 0, v: 0, target: 0, k: stiffness, c: 2 * Math.sqrt(stiffness) * dampingRatio });
    const springs = {
        lookX: spring(40, 0.8), lookY: spring(40, 0.8),
        bank: spring(60, 0.55), pitch: spring(60, 0.6),
        hover: spring(55, 0.75), waveAmount: spring(30, 0.9),
    };
    function stepSprings(dt) {
        const steps = Math.ceil(dt / 0.008);
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
            for (const s of Object.values(springs)) {
                s.v += (s.k * (s.target - s.x) - s.c * s.v) * h;
                s.x += s.v * h;
            }
        }
    }
    const state = { hop: 0, wave: 0, summon: 0, rotorBoost: 0, nextBlink: 1.5, blink: 0, dragLetGo: 0 };
    const SUMMON_SECONDS = 1.5;
    const smoothstep = x => x * x * (3 - 2 * x);
    const easeInOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    let size = { w: 0, h: 0 };
    let qualityScale = 1;   // lowered automatically on slow devices to keep motion smooth
    function resize() {
        const w = host.clientWidth || 1;
        const h = host.clientHeight || 1;
        if (w === size.w && h === size.h) return;
        size = { w, h };
        // Render above screen resolution (most at small sizes) so edges and outlines stay crisp.
        const dpr = window.devicePixelRatio || 1;
        renderer.setPixelRatio(THREE.MathUtils.clamp(dpr * (h < 220 ? 2 : 1) * qualityScale, 0.75, 2));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Fit Ory (about 3.9 wide; 4.3 tall from the thruster to the rice tips) snugly in the box.
        const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
        const distance = 1.04 * Math.max(2.4 / Math.tan(halfFov), 2.0 / (Math.tan(halfFov) * camera.aspect));
        camera.position.set(0, distance * 0.12, distance);
        camera.lookAt(0, 0.32, 0);
        camera.updateProjectionMatrix();
        // Ink lines in CSS pixels: bolder on the big preview, still visible at button size.
        outline.resolution.value.set(w, h);
        outline.thickness.value = THREE.MathUtils.clamp(h / 60, 2, 4.5);
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    // Look toward the pointer anywhere on the page.
    function onPointerMove(event) {
        const rect = host.getBoundingClientRect();
        const dx = (event.clientX - (rect.left + rect.width / 2)) / Math.max(window.innerWidth / 2, 1);
        const dy = (event.clientY - (rect.top + rect.height / 2)) / Math.max(window.innerHeight / 2, 1);
        springs.lookX.target = THREE.MathUtils.clamp(dx, -1, 1);
        springs.lookY.target = THREE.MathUtils.clamp(dy, -1, 1);
    }
    if (interactive) window.addEventListener('pointermove', onPointerMove, { passive: true });

    const clock = new THREE.Clock();
    const perf = { frames: 0, time: 0 };
    let frame = 0;
    let running = false;
    let last = { x: 0, y: 0, t: 0 };
    function tick() {
        frame = requestAnimationFrame(tick);
        const dt = Math.min(clock.getDelta(), 0.1);
        const t = clock.elapsedTime;
        // Smoothness first: if frames come slower than 30 per second, draw fewer pixels.
        perf.frames++;
        perf.time += dt;
        if (perf.frames === 90) {
            if (perf.time / perf.frames > 1 / 30 && qualityScale > 0.5) {
                qualityScale /= 1.5;
                size = { w: 0, h: 0 };
                resize();
            }
            perf.frames = 0;
            perf.time = 0;
        }
        stepSprings(dt);
        const look = { x: springs.lookX.x, y: springs.lookY.x };

        // Floating: two slow waves layered so the bob never looks mechanical.
        const calm = reducedMotion ? 0.25 : 1;
        const bob = (Math.sin(t * 1.6) * 0.07 + Math.sin(t * 0.73 + 1.2) * 0.035) * calm;
        // Drag tilt fades back to level on its own after the pointer stops.
        springs.bank.target *= Math.exp(-dt * 4);
        springs.pitch.target *= Math.exp(-dt * 4);

        // Hop with squash and stretch: crouch, leap with a smooth full turn, soft landing.
        let hopY = 0;
        let hopTurn = 0;
        let squash = 0;
        if (state.hop > 0) {
            state.hop = Math.max(0, state.hop - dt / 1.05);
            const p = 1 - state.hop;
            if (p < 0.14) {
                const k = smoothstep(p / 0.14);
                squash = -0.1 * k;
                hopY = -0.08 * k;
            } else if (p < 0.78) {
                const k = (p - 0.14) / 0.64;
                hopY = Math.sin(k * Math.PI) * 0.62 - 0.08 * (1 - smoothstep(Math.min(k * 4, 1)));
                squash = 0.08 * (1 - smoothstep(Math.min(k * 3, 1)));
                hopTurn = easeInOutCubic(k) * Math.PI * 2;
            } else {
                const k = (p - 0.78) / 0.22;
                squash = -0.09 * Math.sin(k * Math.PI) * (1 - k * 0.3);
                hopTurn = Math.PI * 2;
            }
            if (state.hop === 0) hopTurn = 0;
        }

        // Summon (tapped to open the chat): crouch and gather, rocket up in a double spin,
        // land, then open both arms toward the screen to present the chat window.
        let present = 0;      // 0..1 how far the arms are open in the presenting pose
        let lean = 0;         // turn toward the chat window that opens up and to the left
        let glow = 0;         // aura and thruster brightness
        if (state.summon > 0) {
            state.summon = Math.max(0, state.summon - dt / SUMMON_SECONDS);
            const p = 1 - state.summon;
            if (p < 0.14) {
                const k = smoothstep(p / 0.14);
                squash = -0.15 * k;
                hopY = -0.12 * k;
                glow = k * 0.5;
            } else if (p < 0.56) {
                const k = (p - 0.14) / 0.42;
                hopY = Math.sin(k * Math.PI) * 0.6 - 0.12 * (1 - smoothstep(Math.min(k * 4, 1)));
                squash = 0.12 * (1 - smoothstep(Math.min(k * 3, 1)));
                hopTurn = easeInOutCubic(k) * Math.PI * 4;
                glow = 0.5 + Math.sin(k * Math.PI) * 0.5;
            } else if (p < 0.68) {
                const k = (p - 0.56) / 0.12;
                squash = -0.11 * Math.sin(k * Math.PI);
                hopTurn = Math.PI * 4;
                glow = 0.5;
            } else {
                const k = (p - 0.68) / 0.32;
                hopTurn = Math.PI * 4;
                present = k < 0.75 ? smoothstep(Math.min(k / 0.3, 1)) : 1 - smoothstep((k - 0.75) / 0.25);
                lean = present;
                hopY = present * 0.08;
                glow = 0.5 + present * 0.5;
            }
            if (state.summon === 0) hopTurn = 0;
            state.rotorBoost = Math.max(state.rotorBoost, glow * 1.6);
        }
        const hover = springs.hover.x;
        ory.root.position.y = bob + hopY + hover * 0.1;
        ory.root.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6);
        const lift = ory.root.position.y;
        ground.scale.set(2.2 - lift * 0.9, 1.1 - lift * 0.45, 1);
        ground.material.opacity = THREE.MathUtils.clamp(0.34 - lift * 0.25, 0.1, 0.4);
        aura.position.y = 0.2 + lift * 0.8;
        aura.material.opacity = Math.min(1, 0.62 + hover * 0.2 + glow * 0.38);
        ory.root.rotation.z = -springs.bank.x + Math.sin(t * 1.1) * 0.025 * calm;
        ory.root.rotation.x = springs.pitch.x + Math.sin(t * 1.37 + 0.5) * 0.018 * calm + hover * 0.06 + lean * 0.14;
        ory.root.rotation.y = hopTurn + look.x * 0.3 * (1 - lean) - 0.1 - lean * 0.45;

        // Head follows the pointer further than the body, with the face sliding on the visor.
        ory.head.rotation.y = look.x * 0.42;
        ory.head.rotation.x = look.y * 0.26;
        ory.head.rotation.z = -look.x * 0.06;
        ory.face.position.x = look.x * 0.06;
        ory.face.position.y = -0.04 - look.y * 0.04;

        // Blink every few seconds.
        state.nextBlink -= dt;
        if (state.nextBlink <= 0) { state.blink = 1; state.nextBlink = 2.5 + Math.random() * 3.5; }
        state.blink = Math.max(0, state.blink - dt / 0.2);
        const lid = 1 - smoothstep(Math.sin(state.blink * Math.PI)) * 0.92;
        ory.eyes.forEach(eye => { eye.scale.y = lid; });

        // Propellers spin; faster while dragged, hovered or hopping.
        state.rotorBoost = Math.max(0, state.rotorBoost - dt * 0.8);
        const wantRate = 24 + (state.rotorBoost + hover + (state.hop > 0 ? 1 : 0)) * 20;
        state.spinRate = (state.spinRate ?? 24) + (wantRate - (state.spinRate ?? 24)) * (1 - Math.exp(-dt * 3));
        const spinRate = state.spinRate;
        ory.rotors.forEach(({ blades, blur }, i) => {
            blades.rotation.y += spinRate * dt * (i ? 1 : -1);
            blur.material.opacity = 0.18 + Math.min(spinRate / 80, 0.3);
        });

        // Thruster flicker, rice stalks swaying in the downdraft.
        ory.flame.scale.set(1, 0.85 + Math.sin(t * 18) * 0.05 + Math.sin(t * 31) * 0.03 + hover * 0.25 + Math.max(hopY, 0) * 0.8 + glow * 0.5, 1);
        ory.stalks.forEach((stalk, i) => {
            stalk.rotation.x = (Math.sin(t * 2.2 + i * 1.7) * 0.07 + Math.sin(t * 3.7 + i) * 0.025) * calm - springs.pitch.x * 0.4;
        });

        // Wave (greeting) and cheer (thumbs pump on hover).
        if (state.wave > 0) state.wave = Math.max(0, state.wave - dt / 2);
        springs.waveAmount.target = state.wave > 0.12 ? 1 : 0;
        const raise = springs.waveAmount.x;
        const waving = Math.sin((1 - state.wave) * Math.PI * 6) * raise;
        ory.arms[-1].shoulder.rotation.z = -0.55 - hover * 0.3 * (1 - present) - Math.max(raise * 0.95, present * 1.25);
        ory.arms[-1].hand.rotation.z = waving * 0.55;
        ory.thumb.rotation.z = -0.15 + Math.sin(t * 6) * 0.1 * hover;
        ory.tablet.rotation.y = -0.45 + look.x * 0.15;
        ory.arms[1].shoulder.rotation.z = 0.35 + Math.sin(t * 1.6 + 0.8) * 0.03 * calm + present * 1.05;
        ory.tablet.rotation.y += present * 0.45;

        renderer.render(scene, camera);
    }

    function start() {
        if (running) return;
        running = true;
        clock.getDelta();
        tick();
    }
    function stop() {
        running = false;
        cancelAnimationFrame(frame);
    }
    // Draw only while Ory is on screen and the tab is visible.
    let active = true;
    const sync = () => (active && !document.hidden ? start() : stop());
    const onVisibility = sync;
    document.addEventListener('visibilitychange', onVisibility);
    sync();

    return {
        canvas,
        /** Tap: hop with a spin. */
        hop() { if (state.hop === 0) state.hop = 1; },
        /** Tapped to open the chat: gather, double-spin leap, then present with open arms.
         *  Returns the seconds until the arms open, when the chat window should appear. */
        summon() {
            state.hop = 0;
            state.summon = 1;
            return SUMMON_SECONDS * 0.7;
        },
        /** Greeting: wave the thumbs-up hand. */
        wave() { state.wave = 1; },
        /** Pointer over Ory: lean in, pump the thumb, spin up. */
        setHover(on) { springs.hover.target = on ? 1 : 0; },
        /** While dragged: bank and pitch with the movement. */
        dragMove(x, y) {
            const now = performance.now();
            const dtMs = Math.max(now - last.t, 16);
            if (now - last.t < 200) {
                springs.bank.target = THREE.MathUtils.clamp(((x - last.x) / dtMs) * 0.9, -0.55, 0.55);
                springs.pitch.target = THREE.MathUtils.clamp(((y - last.y) / dtMs) * 0.6, -0.35, 0.35);
                state.rotorBoost = 1;
            }
            last = { x, y, t: now };
        },
        setReducedMotion(value) { reducedMotion = value; },
        /** Pause drawing while Ory is hidden (for example on the chat page). */
        setActive(on) { active = Boolean(on); sync(); },
        dispose() {
            stop();
            resizeObserver.disconnect();
            window.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('visibilitychange', onVisibility);
            renderer.dispose();
            canvas.remove();
        },
    };
}
