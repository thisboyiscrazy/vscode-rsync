//
// Safety regression tests for the data-loss bugs (#97, #126, #134, #137).
//
// These tests run under plain Mocha (no VS Code host). Config.ts imports the
// 'vscode' module at load time, so we install a tiny stub before requiring it.
//

import * as assert from 'assert';
import * as os from 'os';
import * as path from 'path';

type ConfigModule = typeof import('../src/Config');

function loadConfigModule(workspaceRoot?: string): ConfigModule {
    const Module = require('module');
    const original = Module.prototype.require;

    Module.prototype.require = function (name: string) {
        if (name === 'vscode') {
            return {
                workspace: {
                    rootPath: workspaceRoot,
                    getConfiguration: () => ({
                        get: (_key: string, defaultValue?: any) => defaultValue,
                    }),
                },
            };
        }

        return original.apply(this, arguments);
    };

    delete require.cache[require.resolve('../src/Config')];
    const mod = require('../src/Config');

    Module.prototype.require = original;
    return mod;
}

const mod = loadConfigModule('/tmp/ws');
const { isRemotePath, isUnsafeLocalPath, isUnsafeRemotePath, Config } = mod;

function makeConfig(): any {
    return new Config({
        get: (_key: string, defaultValue?: any) => defaultValue,
    } as any);
}

suite('isRemotePath', () => {
    test('accepts ssh/scp style remotes', () => {
        assert.strictEqual(isRemotePath('user@host:/path'), true);
        assert.strictEqual(isRemotePath('host:/path'), true);
        assert.strictEqual(isRemotePath('host:'), true);
        assert.strictEqual(isRemotePath('host:~/project'), true);
    });

    test('rejects local and windows paths', () => {
        assert.strictEqual(isRemotePath('/tmp/project'), false);
        assert.strictEqual(isRemotePath('relative/path'), false);
        assert.strictEqual(isRemotePath('C:/Users/me/project'), false);
        assert.strictEqual(isRemotePath('C:\\Users\\me\\project'), false);
        assert.strictEqual(isRemotePath('C:'), false);
        assert.strictEqual(isRemotePath(''), false);
        assert.strictEqual(isRemotePath(null as any), false);
    });
});

suite('isUnsafeLocalPath', () => {
    test('rejects empty and filesystem roots', () => {
        assert.strictEqual(isUnsafeLocalPath(''), true);
        assert.strictEqual(isUnsafeLocalPath('   '), true);
        assert.strictEqual(isUnsafeLocalPath(null as any), true);
        assert.strictEqual(isUnsafeLocalPath('/'), true);
        assert.strictEqual(isUnsafeLocalPath('//'), true);
        assert.strictEqual(isUnsafeLocalPath('~'), true);
    });

    test('rejects the home directory and its parents', () => {
        const home = os.homedir();
        assert.strictEqual(isUnsafeLocalPath(home), true);
        assert.strictEqual(isUnsafeLocalPath(home + '/'), true);
        assert.strictEqual(isUnsafeLocalPath(home + '/.'), true);
        assert.strictEqual(isUnsafeLocalPath(path.dirname(home)), true);
    });

    test('accepts a real project directory', () => {
        const home = os.homedir();
        assert.strictEqual(isUnsafeLocalPath(path.join(home, 'project')), false);
        assert.strictEqual(isUnsafeLocalPath('/var/www/project'), false);
    });
});

suite('isUnsafeRemotePath', () => {
    test('rejects empty/missing remote (issues #97/#126/#137)', () => {
        assert.strictEqual(isUnsafeRemotePath(''), true);
        assert.strictEqual(isUnsafeRemotePath('   '), true);
        assert.strictEqual(isUnsafeRemotePath(null as any), true);
    });

    test('rejects remote home/root targets (issue #134)', () => {
        const unsafe = [
            'host:',
            'host:/',
            'host://',
            'user@host:',
            'user@host:/',
            'host:~',
            'host:~/',
            'host:~/..',
            'host:.',
            'host:..',
            'host:./',
            'user@host:/root',
            'user@host:/home',
            'user@host:/home/user',
            'user@host:/home/user/',
        ];
        for (const value of unsafe) {
            assert.strictEqual(isUnsafeRemotePath(value), true, value);
        }
    });

    test('accepts real remote project paths', () => {
        const safe = [
            'host:project',
            'host:project/',
            'user@host:/var/www/project',
            'user@host:/home/user/project',
            'user@host:~/project',
            'host:/srv/app',
        ];
        for (const value of safe) {
            assert.strictEqual(isUnsafeRemotePath(value), false, value);
        }
    });

    test('treats local target paths the same as local safety rules', () => {
        const home = os.homedir();
        assert.strictEqual(isUnsafeRemotePath('/'), true);
        assert.strictEqual(isUnsafeRemotePath(home), true);
        assert.strictEqual(isUnsafeRemotePath('/tmp/project'), false);
    });
});

suite('Config.normalizePath', () => {
    test('preserves trailing ":" (remote home) and does not turn it into ":/" (#134)', () => {
        const config = makeConfig();
        assert.strictEqual(config.normalizePath('user@host:'), 'user@host:');
        assert.strictEqual(config.normalizePath('host:'), 'host:');
    });

    test('normalizes remote project paths without translating them', () => {
        const config = makeConfig();
        assert.strictEqual(config.normalizePath('user@host:/var/www/app'), 'user@host:/var/www/app/');
        assert.strictEqual(config.normalizePath('user@host:/var/www/app/'), 'user@host:/var/www/app/');
    });

    test('returns null for empty/invalid values', () => {
        const config = makeConfig();
        assert.strictEqual(config.normalizePath(''), null);
        assert.strictEqual(config.normalizePath('   '), null);
        assert.strictEqual(config.normalizePath(null as any), null);
        assert.strictEqual(config.normalizePath(undefined as any), null);
    });

    test('normalizes local paths with a trailing separator', () => {
        const config = makeConfig();
        assert.strictEqual(config.normalizePath('/tmp/project'), '/tmp/project/');
        assert.strictEqual(config.normalizePath('/tmp/project/'), '/tmp/project/');
    });
});
