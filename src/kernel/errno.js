const MESSAGES = {
    ENOENT:     'No such file or directory',
    EACCES:     'Permission denied',
    EEXIST:     'File exists',
    ENOTDIR:    'Not a directory',
    EISDIR:     'Is a directory',
    EBADF:      'Bad file descriptor',
    EPIPE:      'Broken pipe',
    EINVAL:     'Invalid argument',
    ECHILD:     'No child processes',
    ENOEXEC:    'Exec format error',
};


export class KernelError extends Error {
    constructor(code, detail = '') {
        const text = MESSAGES[code] ?? code;
        super(detail ? detail + ': ' + text : text);
        this.code = code;
    }
}