import { VFS } from './vfs.js';
import { createPipe, openVfsFile } from './file.js';
import { KernelError } from './errno.js';

class Process {
    constructor(pid, ppid, env, cwd) {
        this.pid = pid;
        this.ppid = ppid;
        this.env = env;
        this.cwd = cwd;
        this.fds = new Map();   // tabel of file descriptor
        this.state = 'R';       // R = running
        this.exitCode = null;
        this.exit = null;
    }

    allocFd(fileDesc) {
        let i = 0;
        while (this.fds.has(i)) i++;
        this.fds.set(i, fileDesc);
        return i;
    }

    get(fd) {
        const f = this.fds.get(fd);
        if (!f) throw new KernelError('EBADF', 'fd' + fd);
        return f;
    }
}

export class Kernel {
    constructor() {
        this.vfs = new VFS();
        this.procs = new Map();
        this.nextPid = 1;
    }

    //  path    : file executive of VFS
    //  argv    : arg
    //  parent  : process of the father or undefined

    spawn(path, argv, parent, fdmap = {}) {
        const abs = this.vfs.normalize(parent?.cwd ?? '/', path);
        const st = this.vfs.stat(abs);
        if (st.type !== 'file') throw new KernelError('EACCES', abs);
        if ((st.mode & 0o111) === 0) throw new KernelError('EACCES', abs);

        let raw = new TextDecoder().decode(this.vfs.readFile(abs));
        if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
        raw = raw.replace(/\r\n/g, '\n');
        const n1 = raw.indexOf('\n');
        const firstLine = (n1 === -1 ? raw : raw.slice(0, n1)).trim();
        if (!firstLine.startsWith('#!js')) throw new KernelError('ENOEXEC', abs);
        const code = n1 === -1 ? '' : raw.slice(n1 + 1);

        const env = { PATH: '/bin', HOME: '/root', ...(parent?.env ?? {}) };
        const p = new Process(this.nextPid++, parent?.pid ?? 0, env, parent?.cwd ?? '/');
        for (const [num, fileDesc] of Object.entries(fdmap)) {
            p.fds.set(Number(num), fileDesc.dup());
        }
        this.procs.set(p.pid, p);

        // Transform the text of the file in a function executable
        const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
        const main = new AsyncFunction('sys', 'argv', code);

        p.exit = (async () => {
            const sys = this.makeSys(p);
            let ec = 0;
            try { ec = (await main(sys, argv)) ?? 0; } 
            catch (e) {
                ec = 1;
                await sys.write(2, argv[0] + ': ' + e.message + '\n').catch(() => {});
            }
            
            // exit()
            p.fds.forEach(f => f.close());
            p.fds.clear();
            p.state = 'Z';
            p.exitCode = ec;
            return ec;
        })();

        return p;
    }

    openFile(cwd, path, mode) {
        return openVfsFile(this.vfs, this.vfs.normalize(cwd, path), mode);
    }

    // That wait the end of a process
    async waitpid(pid) {
        const child = this.procs.get(pid);
        if (!child) throw new KernelError('ECHILD', 'pid ' + pid);
        const code = await child.exit;
        this.procs.delete(pid);
        return code;
    }

    // The system calls
    makeSys(p) {
        const enc = new TextEncoder();
        const abs = path => this.vfs.normalize(p.cwd, path);
        return {
            pid: p.pid,
            env: p.env,
            getcwd: () => p.cwd,
            read:   (fd, max = 4096) => p.get(fd).impl.read(max),
            write:  (fd, data) => p.get(fd).impl.write(typeof data === 'string' ? enc.encode(data) : data),
            close:  fd => { p.get(fd).close(); p.fds.delete(fd); },
            open: (path, mode = 'r') => p.allocFd(this.openFile(p.cwd, path, mode)),
            pipe:   () => { const [r, w] = createPipe(); return [p.allocFd(r), p.allocFd(w)]; },
            readFile:   path => this.vfs.readFile(abs(path)),
            writeFile:  (path, data) => this.vfs.writeFile(abs(path), data),
            readdir:    path => this.vfs.readdir(abs(path)),
            stat:       path => this.vfs.stat(abs(path)),
            spawn: async (path, argv, map = {}) => {
                const inherited = {};
                for (const [cf, pf] of Object.entries(map)) inherited[cf] = p.get(pf);
                return this.spawn(path, argv, p, inherited).pid;
            },
            waitpid: pid => this.waitpid(pid),
        };
    }
}