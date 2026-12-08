import {
    WorkspaceConfiguration,
    workspace
} from 'vscode';
import * as path from 'path';
import * as child from 'child_process';
import * as os from 'os';

export const isRemotePath = function (value: string): boolean {
    if (value == null || value === '') return false;

    // Do not mistake a Windows drive path (e.g. C:\foo or C:) for a remote.
    if (/^[A-Za-z]:(?:[\\/]|$)/.test(value)) return false;

    // rsync treats anything with a host part before ":" as remote.
    return /^(?:[^@:/\\]+@)?[^:/\\]+:/.test(value);
};

export const isUnsafeLocalPath = function (localPath: string): boolean {
    if (localPath == null) return true;

    let p = localPath.trim();
    if (p === '') return true;
    if (/^[\\/]+$/.test(p)) return true;

    const home = os.homedir();
    if (p === '~' || /^~[\\/]/.test(p)) {
        if (!home) return true;
        p = home + p.slice(1);
    }

    const isWindows = process.platform === 'win32';

    // Normalize both separator styles so that paths such as `/`, `//`,
    // `/home/user/.` or `C:\Users\user\..` cannot sneak past the checks.
    p = p.replace(isWindows ? /\//g : /\\/g, isWindows ? '\\' : '/');
    p = isWindows ? path.win32.normalize(p) : path.posix.normalize(p);

    while (p.length > 2 && (p[p.length - 1] === '/' || p[p.length - 1] === '\\')) {
        p = p.slice(0, -1);
    }

    // The filesystem root, e.g. `/` or `C:\`.
    if (p === path.parse(p).root) return true;
    if (/^[A-Za-z]:[\\/]?$/.test(p)) return true;

    if (home) {
        const comparedPath = isWindows ? p.toLowerCase() : p;
        const comparedHome = (isWindows ? home.toLowerCase() : home)
            .replace(isWindows ? /\//g : /\\/g, isWindows ? '\\' : '/');

        // Block the home directory itself and all of its parents (e.g. /home
        // or C:\Users) where `--delete` would be catastrophic.
        if (comparedHome === comparedPath || comparedHome.startsWith(comparedPath + path.sep)) {
            return true;
        }
    }

    return false;
};

export const isUnsafeRemotePath = function (remotePath: string): boolean {
    if (remotePath == null) return true;

    const p = remotePath.trim();
    if (p === '') return true;
    if (p === '~' || p === '~/') return true;

    // Local targets are possible too (local to local sync).
    if (!isRemotePath(p)) return isUnsafeLocalPath(p);

    const match = /^(?:[^@:/\\]+@)?[^:/\\]+:(.*)$/.exec(p);
    if (!match) return true;

    const target = match[1].replace(/\\/g, '/');

    // "host:" and "host:/" mean the remote home/root directory.
    if (target === '' || /^\/*$/.test(target)) return true;

    if (target[0] === '~') {
        // "~otheruser" is someone's home directory. "~" and paths that
        // resolve back to "~" (e.g. "~/project/..") are unsafe too.
        if (target !== '~' && target[1] !== '/') return true;

        const relative = target.slice(1).replace(/^\/+/, '');
        let normalized = path.posix.normalize(relative === '' ? '.' : relative);
        while (normalized.length > 1 && normalized[normalized.length - 1] === '/') {
            normalized = normalized.slice(0, -1);
        }
        if (normalized === '.' || normalized === '..' || normalized.indexOf('../') === 0) {
            return true;
        }

        return false;
    }

    let normalized = path.posix.normalize(target[0] === '/' ? target.replace(/^\/+/, '/') : target);
    while (normalized.length > 1 && normalized[normalized.length - 1] === '/') {
        normalized = normalized.slice(0, -1);
    }

    if (target[0] !== '/') {
        // Relative remote paths live in the remote home directory. Refuse
        // paths that resolve to the home directory or escape it.
        if (normalized === '.' || normalized === '..' || normalized.indexOf('../') === 0) {
            return true;
        }

        return false;
    }

    // Refuse remote system/home roots where --delete would be catastrophic.
    if (normalized === '/root' || normalized === '/home' || normalized === '/Users') return true;
    if (/^\/home\/[^/]+\/?$/.test(normalized)) return true;
    if (/^\/Users\/[^/]+\/?$/.test(normalized)) return true;

    return false;
};

export class Site { 
    
    constructor(
        public name: string,
        public upOnly: boolean,
        public downOnly: boolean,
        public localPath: string,
        public remotePath: string,
        public deleteFiles: boolean,
        public flags: string,
        public exclude: Array<string>,
        public include: Array<string>,
        public chmod: string,
        public shell: string,
        public executableShell: string,
        public executable: string,
        public afterSync: string[],
        public preSyncUp: string[],
        public postSyncUp: string[],
        public preSyncDown: string[],
        public postSyncDown: string[],
        public options: Array<Array<string>>,
        public args: Array<string>
    ) {}

}

export class Config {
    notification: boolean;
    confirmDelete: boolean;
    autoShowOutput: boolean;
    autoShowOutputOnError: boolean;
    autoHideOutput: boolean;
    onFileSave: boolean;
    onFileSaveIndividual: boolean;
    onFileLoadIndividual: boolean;
    showProgress: boolean;
    sites: Array<Site>;
    cygpath: string;
    watchGlobs: Array<string>;
    useWSL: boolean;
    siteMap: Map<string, Site>;
    _workspaceFolder: string = workspace.rootPath ? workspace.rootPath : "";
    _workspaceFolderBasename: string = workspace.rootPath ? path.basename(workspace.rootPath) : "";

    constructor(config: WorkspaceConfiguration) {
        this.onFileSave = config.get('onSave', false);
        this.onFileSaveIndividual = config.get('onSaveIndividual', false);
        this.onFileLoadIndividual = config.get('onLoadIndividual', false);
        this.showProgress = config.get('showProgress', true);
        this.notification = config.get('notification', false);
        this.confirmDelete = config.get('confirmDelete', true);
        this.autoShowOutput = config.get('autoShowOutput', false);
        this.autoShowOutputOnError = config.get('autoShowOutputOnError', true);
        this.autoHideOutput = config.get('autoHideOutput', false);
        this.cygpath = config.get('cygpath', undefined);
        this.watchGlobs = config.get('watchGlobs', []);
        this.useWSL = config.get('useWSL', false);
        
        let site_default = new Site(
            config.get('name', null),
            false,
            false,
            config.get('local', null),
            config.get('remote', null),
            config.get('delete', false),
            config.get('flags', 'rlptzv'),
            config.get('exclude', ['.git', '.vscode']),
            config.get('include', []),
            config.get('chmod', undefined),
            config.get('shell', undefined),
            config.get('executableShell', undefined),
            config.get('executable', 'rsync'),
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            config.get('options', []),
            config.get('args', []),
        )

        let sites: Array<Site> = [];
        let config_sites: Array<Site> = config.get('sites', []);

        if(config_sites.length == 0) {
            sites.push(site_default);
        } else {
            for(let site of config_sites) {
                let clone = Object.assign({},site_default);
                clone = Object.assign(clone,site);
                sites.push(clone);
            }
        }

        let workspaceLocal = workspace.rootPath

        for(let site of sites) {
            if(site.localPath === null || site.localPath == "null" || site.localPath === "") {
                site.localPath = workspaceLocal;
            }
            if(workspaceLocal != null) {
                if(site.localPath != null) {
                    site.localPath = this.expandVars(site.localPath)
                }
                
                for(let i = 0; i < site.options.length; i ++) {
                    const site_option = site.options[i];
                    for(let j = 0; j < site_option.length; j++ ) {
                        site_option[j] = this.expandVars(site_option[j]);
                    }
                }

                if(site.remotePath != null) {
                    site.remotePath = this.expandVars(site.remotePath);
                }
            } 

            // Local and remote paths have different rules. Most importantly a
            // remote path must not be passed through cygpath/wslpath, and a
            // trailing ":" (remote home) must not become ":/" (remote root).
            site.localPath = this.normalizePath(site.localPath);
            site.remotePath = this.normalizePath(site.remotePath);
        }

        var siteMap = new Map<string, Site>(); 

        for(let s of sites) {
            var s_key = s.name ? s.name : s.remotePath;
            siteMap.set(s_key,s);
        }

        this.siteMap = siteMap;

        this.sites = sites;
    }

    expandVars(path: string) {
        path = path.replace("${workspaceRoot}",this._workspaceFolder);
        path = path.replace("${workspaceFolder}",this._workspaceFolder);
        path = path.replace("${workspaceFolderBasename}",this._workspaceFolderBasename);
        return path;
    }

    normalizePath(value: string): string {
        if(value == null) return null;

        const trimmed = value.trim();
        if(trimmed === '') return null;

        if(isRemotePath(trimmed)) {
            let remote = trimmed;

            // Preserve the trailing ":" (remote home). Appending "/" here
            // turns it into the remote root (see issue #134).
            if(remote[remote.length - 1] != '/' && remote[remote.length - 1] != ':') {
                remote += '/';
            }

            return remote;
        }

        let local = this.translatePath(trimmed);

        if(local == null || local.trim() === '') return null;

        if(local[local.length - 1] != '/' && local[local.length - 1] != '\\') {
            local += '/';
        }

        return local;
    }

    translatePath(path: string): string {
        
        if(path == null) return null;
        
        if(path[0] == '/') return path;

        if(this.cygpath) {
            let rtn = child.spawnSync(this.cygpath, [path]);
            if(rtn.status != 0) {
                throw new Error("Path Tranlate Issue:" + rtn.stderr.toString());
            }
            if(rtn.error) {
                throw rtn.error;
            }
            let s_rtn = rtn.stdout.toString();
            s_rtn = s_rtn.trim();
            return s_rtn;
        }

        if(this.useWSL) {
            let r_path = path.replace(/\\/g,"\\\\");
            let rtn = child.spawnSync("wsl", ["wslpath", r_path]);
            if(rtn.status != 0) {
                throw new Error("Path Tranlate Issue:" + rtn.stderr.toString());
            }
            if(rtn.error) {
                throw rtn.error;
            }
            let s_rtn = rtn.stdout.toString();
            s_rtn = s_rtn.trim();
            return s_rtn;
        }

        return path;
    }

}
