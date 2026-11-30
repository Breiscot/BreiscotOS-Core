export function installBin(vfs) {
    vfs.mkdirp('/bin');

    vfs.writeFile('/bin/echo', String.raw`#!js 
        await sys.write(1, argv.slice(1).join(' ') + '\n');
        `, 0o755);

    vfs.writeFile('/bin/ls', String.raw`#!js
        for (const name of sys.readdir(argv[1] ?? '.')) {
            await sys.write(1, name + '\n'); 
        }
        `, 0o755);

    vfs.writeFile('/bin/cat', String.raw`#!js
        const files = argv.slice(1);
        
        if (files.length === 0) {
            while (true) {
                const chunk = await sys.read(0);
                if (chunk.length === 0) break;
                await sys.write(1, chunk);
            }
            return 0;
        }
        
        let status = 0;
        for (const f of files) {
            try {
                await sys.write(1, sys.readFile(f));
            } catch (e) {
                await sys.write(2, 'cat: ' + e.message + '\n');
                status = 1; 
            }
        }
        return status;
        `, 0o755);
}