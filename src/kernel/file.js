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