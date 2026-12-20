const layer = document.getElementById('windows');
const wins = new Map();
let zTop = 10;
let count = 0;

function notify() {
    document.dispatchEvent(new CustomEvent('vm-change'));
}

function focusWin(w) {
    wins.forEach((o) => o.el.classList.remove('focused'));
    w.el.classList.add('focused');
    w.el.style.zIndex = ++zTop;
}

export function isOpen(id) {
    return wins.has(id);
}

export function createWindow({ id, title, width = 720, height = 460, keepAlive = false }) {
    const existing = wins.get(id);
    if (existing) { existing.show(); return existing; }
    
    width = Math.min(width, innerWidth - 20);
    height = Math.min(height, innerHeight - 140);
    const offset = (count++ % 8) * 28;

    const el = document.createElement('div');
    el.className = 'win';
    el.style.width = width + 'px';
    el.style.height = height + 'px';
    el.style.left = (innerWidth - width) / 2 + offset + 'px';
    el.style.top = 50 + offset + 'px';
    el.innerHTML = `
        <div class="titlebar">
            <div class="lights">
                <i class="r" data-act="close"></i>
                <i class="y" data-act="min"></i>
                <i class="g" data-act="max"></i>
            </div>
            <div class="title"></div>
            <div style="width:52px"></div>
        </div>
        <div class="body"></div>`;
    el.querySelector('.title').textContent = title;
    layer.appendChild(el);

    const w = { id, el, body: el.querySelector('.body') };

    w.setTitle = (t) => { el.querySelector('.title').textContent = t; };
    w.show = () => { el.classList.remove('min'); focusWin(w); notify(); };
    w.minimize = () => { el.classList.add('min'); notify(); };
    w.toggleMax = () => el.classList.toggle('max');
    w.close = () => {
        if (keepAlive) { w.minimize(); return; }
        el.remove();
        wins.delete(id);
        notify;
    };

    // Buttons red, yellow, green
    el.querySelector('.lights').addEventListener('click', (e) => {
        const act = e.target.dataset.act;
        if (act === 'close') w.close();
        else if (act === 'min') w.minimize();
        else if (act === 'max') w.toggleMax();
    });

    // Window mode
    el.addEventListener('pointerdown', () => focusWin(w), true);

    // Movement from title bar
    const bar = el.querySelector('.titlebar');
    bar.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.lights') || el.classList.contains('max')) return;
        const dx = e.clientX - el.offsetLeft;
        const dy = e.clientY - el.offsetTop;
        bar.setPointerCapture(e.pointerId);

        const move = (ev) => {
            const x = Math.min(innerWidth - 80, Math.max(80 - el.offsetWidth, ev.clientX - dx));
            const y = Math.min(innerHeight - 40, Math.max(28, ev.clientY - dy));
            el.style.left = x + 'px';
            el.style.top = y + 'px';
        };
        const up = () => {
            bar.removeEventListener('pointermove', move);
            bar.removeEventListener('pointerup', up);
        };
        bar.addEventListener('pointermove', move);
        bar.addEventListener('pointerup', up);
    });

    // Double click on bar = maximize
    bar.addEventListener('dblclick', (e) => {
        if (!e.target.closest('.lights')) w.toggleMax();
    });

    wins.set(id, w);
    focusWin(w);
    notify();
    return w;
}

