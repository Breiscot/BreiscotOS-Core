// For the moment this is a "fake terminal", I will change it
import { Kernel } from './kernel/kernel.js';
import { FileDesc, createPipe, createNullFile } from './kernel/file.js';
import { installBin } from './userland/bin.js';

const screenEl = document.getElementById('screen');

// It writes the messages of the boot directly on the screen
function say(text) {
    screenEl.textContent += text;
    screenEl.scrollTop = screenEl.scrollHeight;
}

function createScreen() {
    const decoder = new TextDecoder();
    return new FileDesc({
        async read() { return new Uint8Array(0); },
        async write(data) { say(decoder.decode(data, { stream: true })); return data.length; },
        close() {},
    });
}