// Swap the floating Ory button's flat picture for the animated 3D Ory once the page is idle.
// The picture stays when WebGL is unavailable or the 3D Ory cannot start.
import { mountOry3D } from './ory-3d.js';

function webglAvailable() {
    try {
        const canvas = document.createElement('canvas');
        return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch (_) {
        return false;
    }
}

function init() {
    const button = document.querySelector('.oryzatix-assistant-shortcut');
    if (!button || button.querySelector('.ory-3d-host') || !webglAvailable()) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const host = document.createElement('span');
    host.className = 'ory-3d-host';
    host.setAttribute('aria-hidden', 'true');
    button.appendChild(host);

    let ory = null;
    try {
        ory = mountOry3D(host, { reducedMotion: motion.matches });
    } catch (error) {
        console.warn('3D Ory unavailable; keeping the picture.', error);
    }
    if (!ory) {
        host.remove();
        return;
    }
    button.classList.add('ory-3d-ready');
    ory.canvas.addEventListener('webglcontextlost', () => {
        button.classList.remove('ory-3d-ready');
        ory.dispose();
        host.remove();
    });
    motion.addEventListener?.('change', event => ory.setReducedMotion(event.matches));

    // Hover and keyboard focus: Ory leans in and pumps its thumb.
    button.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') ory.setHover(true); });
    button.addEventListener('pointerleave', () => ory.setHover(false));
    button.addEventListener('focus', () => ory.setHover(true));
    button.addEventListener('blur', () => ory.setHover(false));

    // Dragging (handled by the page): bank with the movement, then a little hop on landing.
    let press = null;
    button.addEventListener('pointerdown', event => {
        if (!event.isPrimary) return;
        const rect = button.getBoundingClientRect();
        press = { left: rect.left, top: rect.top };
    });
    button.addEventListener('pointermove', event => { if (press) ory.dragMove(event.clientX, event.clientY); });
    const release = () => {
        if (!press) return;
        const rect = button.getBoundingClientRect();
        if (Math.hypot(rect.left - press.left, rect.top - press.top) > 6) ory.hop();
        press = null;
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);

    // Tapped to open the chat: the page asks for the summon dance and waits for the arms to open.
    button.addEventListener('ory:summon', event => {
        ory.setActive(true);
        event.detail.delay = ory.summon();
    });

    // The page's greeting bubble ("Hi, I'm Ory!") makes Ory wave.
    new MutationObserver(() => {
        if (button.classList.contains('is-introducing')) ory.wave();
    }).observe(button, { attributes: true, attributeFilter: ['class'] });

    // Pause while hidden, such as on the AI Consultation page.
    new IntersectionObserver(entries => ory.setActive(entries.some(entry => entry.isIntersecting))).observe(host);

    // Say hello with a hop when Ory first appears.
    setTimeout(() => ory.hop(), 400);
}

// The AI Consultation header shows the same 3D Ory, smaller and calmer: it looks at the
// pointer, waves when the page opens and hops when tapped, and sleeps while the page is hidden.
function initChatAvatar() {
    const avatar = document.querySelector('#consultation .ai-avatar');
    if (!avatar || avatar.querySelector('.ory-3d-host') || !webglAvailable()) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const host = document.createElement('span');
    host.className = 'ory-3d-host';
    host.setAttribute('aria-hidden', 'true');
    avatar.appendChild(host);

    let ory = null;
    try {
        ory = mountOry3D(host, { reducedMotion: motion.matches });
    } catch (error) {
        console.warn('3D Ory unavailable in the chat header; keeping the picture.', error);
    }
    if (!ory) {
        host.remove();
        return;
    }
    avatar.classList.add('ory-3d-ready');
    ory.canvas.addEventListener('webglcontextlost', () => {
        avatar.classList.remove('ory-3d-ready');
        ory.dispose();
        host.remove();
    });
    motion.addEventListener?.('change', event => ory.setReducedMotion(event.matches));
    avatar.addEventListener('pointerenter', () => ory.setHover(true));
    avatar.addEventListener('pointerleave', () => ory.setHover(false));
    avatar.addEventListener('click', () => ory.hop());

    let visible = false;
    new IntersectionObserver(entries => {
        const now = entries.some(entry => entry.isIntersecting);
        ory.setActive(now);
        if (now && !visible) setTimeout(() => ory.wave(), 300);
        visible = now;
    }).observe(host);
}

const whenIdle = window.requestIdleCallback || (callback => setTimeout(callback, 200));
const initAll = () => { init(); initChatAvatar(); };
if (document.readyState === 'complete') whenIdle(initAll);
else window.addEventListener('load', () => whenIdle(initAll), { once: true });
