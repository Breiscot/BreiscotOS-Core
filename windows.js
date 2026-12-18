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
    
}

