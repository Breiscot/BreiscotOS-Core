import { KernelError } from './errno.js';

export class FileDesc {
    constructor(impl) {
        this.impl = impl;
        this.refs = 1;
    }
    dup() {
        this.refs++;
        return this;
    }
    close() {
        this.refs--;
        if (this.refs === 0) this.impl.close();
    }
}

// Equivalent to /dev/null
export function createNullFile() {
    return new FileDesc({
        async read() { return new Uint8Array(0); },
        async write(data) { return data.length; },
        close() {},
    });
}

// A pipe
export function createPipe() {
    const chunks = [];
    let writers = 1;
    let readers = 1;
    let waiters = [];

    const wake = () => {
        const w = waiters;
        waiters = [];
        w.forEach(resolve => resolve());
    };

    const reader = {
        async read(max) {
            while (chunks.length === 0) {
                if (writers === 0) return new Uint8Array(0);
                await new Promise(resolve => waiters.push(resolve));
            }
            const first = chunks[0];
            if (first.length <= max) return chunks.shift();
            chunks[0] = first.subarray(max);
            return first.subarray(0, max);
        },
        async write() { throw new KernelError('EBADF'); },
        close() { readers--; },
    };

    const writer = {
        async read() { throw new KernelError('EBADF'); },
        async write(data) {
            if (readers === 0) throw new KernelError('EPIPE');
            chunks.push(data);
            wake();
            return data.length;
        },
        close() { writers--; wake(); },
    };

    return [new FileDesc(reader), new FileDesc(writer)];
}

export function openVfsFile(vfs, path, mode = 'r') {
    let node;
    try {
        node = vfs.resolve(path);
    } catch (e) {
        if (e.code !== 'ENOENT' || mode === 'r') throw e;
        vfs.writeFile(path, '');
        node = vfs.resolve(path);
    }
    if (node.type === 'dir') throw new KernelError('EISDIR', path);
    if (mode === 'w') { node.data = new Uint8Array(0); node.mtime = Date.now(); }

    let pos = 0;
    return new FileDesc({
        async read(max) {
            if (mode !== 'r') throw new KernelError('EBADF');
            const chunk = node.data.slice(pos, pos + max);
            pos += chunk.length;
            return chunk;
        },
        async write(data) {
            if (mode === 'r') throw new KernelError('EBADF');
            if (mode === 'a') pos = node.data.length;
            const end = pos + data.length;
            const next = new Uint8Array(Math.max(node.data.length, end));
            next.set(node.data);
            next.set(data, pos);
            node.data = next;
            node.mtime = Date.now();
            pos = end;
            return data.length;
        },
        close() {}, 
    });
}