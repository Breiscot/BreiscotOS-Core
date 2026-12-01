import { VFS } from './vfs.js';
import { createPipe } from './file.js';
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

        const src = new TextDecoder().decode(this.vfs.readFile(abs));
        if (!src.startsWith('#!js\n')) throw new KernelError('ENOEXEC', abs);

        const env = { PATH: '/bin', HOME: '/root', ...(parent?.env ?? {}) };
        const p = new Process(this.nextPid++, parent?.pid ?? 0, env, parent?.cwd ?? '/');

        for (const [num, fileDesc] of Object.entries(fdmap)) {
            p.fds.set(Number(num), fileDesc.dup());
        }
        this.procs.set(p.pid, p);

        // Transform the text of the file in a function executable
        const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
        const main = new AsyncFunction('sys', 'argv', src.slice(5));

        p.exit = (async () => {
            const sys = this.makeSys(p);
            let code = 0;
            try {
                code = (await main(sys, argv)) ?? 0;
            } catch (e) {
                code = 1;
                await sys.write(2, argv[0] + ': ' + e.message + '\n').catch(() => {});
            }
            
            // exit()
            p.fds.forEach(f => f.close());
            p.fds.clear();
            p.state = 'Z';
            p.exitCode = code;
            return code;
        })();

        return p;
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

            read:   (fd, max = 4096) => p.get(fd).impl.read(max),
            write:  (fd, data) => p.get(fd).impl.write(typeof data === 'string' ? enc.encode(data) : data),
            close:  fd => { p.get(fd).close(); p.fds.delete(fd); },
            pipe:   () => { const [r, w] = createPipe(); return [p.allocFd(r), p.allocFd(w)]; },

            readFile:   path => this.vfs.readFile(abs(path)),
            readdir:    path => this.vfs.readdir(abs(path)),
            stat:       path => this.vfs.stat(abs(path)),

            spawn: async (path, argv, map = {}) => {
                const inherited = {};
                for (const [childFd, parentFd] of Object.entries(map)) inherited[childFd] = p.get(parentFd);
                return this.spawn(path, argv, p, inherited).pid;
            },
            waitpid: pid => this.waitpid(pid),
        };
    }
}