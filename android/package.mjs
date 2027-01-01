// Build with just a JDK and the Android SDK. No Gradle or Maven dependencies.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const home = join(process.env.LOCALAPPDATA || homedir(), 'NeatNotesDev')
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(home, 'sdk')
const tools = join(sdk, 'build-tools', '36.0.0')
const platform = join(sdk, 'platforms/android-36/android.jar')
const signing = process.env.NEATNOTES_SIGNING_DIR || join(home, 'signing')
const key = join(signing, 'NeatNotes.p12')
const password = join(signing, 'password.txt')
const apk = resolve('release', 'NeatNotes-' + version + '.apk')

function run(name, ...args) {
  const dir = ['java', 'javac', 'jar', 'keytool'].includes(name)
    ? (process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : '')
    : tools
  const executable = join(dir, name + (process.platform === 'win32' ? '.exe' : ''))
  return execFileSync(executable, args, { stdio: args[0] === 'tf' ? 'pipe' : 'inherit', encoding: 'utf8' })
}

function prepareSigning() {
  if (existsSync(key) && existsSync(password)) return
  if (!process.argv.includes('--init-key')) {
    throw Error('Restore the signing directory, or run node android/package.mjs --init-key for a new app identity.')
  }
  mkdirSync(signing, { recursive: true, mode: 0o700 })
  if (existsSync(key)) throw Error('A signing key already exists. Restore its password file.')
  writeFileSync(password, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  run('keytool', '-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass:file', password,
    '-alias', 'neatnotes', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000', '-dname', 'CN=NeatNotes')
  console.log('Back up this private signing directory securely:', signing)
}

if (!existsSync(platform) || !existsSync(tools)) throw Error('Install SDK platform 36 and Build Tools 36.0.0 under ANDROID_HOME.')
if (!existsSync('dist-android/index.html')) throw Error('Run npm run android:build first.')
const work = mkdtempSync(join(tmpdir(), 'neatnotes-'))
try {
  const classes = join(work, 'classes')
  const res = join(work, 'res')
  const resources = join(work, 'resources.zip')
  const archive = join(work, 'classes.jar')
  const unsigned = join(work, 'unsigned.apk')
  const aligned = join(work, 'aligned.apk')
  mkdirSync(classes)
  mkdirSync(join(res, 'mipmap-xxxhdpi'), { recursive: true })
  copyFileSync('public/icons/icon-192.png', join(res, 'mipmap-xxxhdpi/icon.png'))
  run('aapt2', 'compile', '--dir', res, '-o', resources)
  run('aapt2', 'link', '-I', platform, '--manifest', 'android/AndroidManifest.xml',
    '--version-name', version, '-o', unsigned, resources)
  run('javac', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options',
    '-bootclasspath', platform + delimiter + join(tools, 'core-lambda-stubs.jar'),
    '-d', classes, 'android/MainActivity.java')
  run('jar', 'cf', archive, '-C', classes, '.')
  run('java', '-cp', join(tools, 'lib/d8.jar'), 'com.android.tools.r8.D8',
    '--release', '--lib', platform, '--min-api', '26', '--output', work, archive)
  // jar normalizes nested asset paths to forward slashes even on Windows.
  cpSync('dist-android', join(work, 'assets'), { recursive: true })
  run('jar', 'uf', unsigned, '-C', work, 'classes.dex', '-C', work, 'assets')
  const entries = new Set(run('jar', 'tf', unsigned).split(/\r?\n/))
  const html = readFileSync('dist-android/index.html', 'utf8')
  for (const [, path] of html.matchAll(/(?:src|href)="\.\/(.*?)"/g)) {
    if (!entries.has('assets/' + path)) throw Error('Missing APK asset: ' + path)
  }
  run('zipalign', '4', unsigned, aligned)
  prepareSigning()
  mkdirSync('release', { recursive: true })
  const sign = (...args) => run('java', '-jar', join(tools, 'lib/apksigner.jar'), ...args)
  sign('sign', '--ks', key, '--ks-pass', 'file:' + password, '--v4-signing-enabled', 'false',
    '--out', apk, aligned)
  sign('verify', '--verbose', '--print-certs', apk)
  console.log(apk)
} finally {
  rmSync(work, { recursive: true, force: true })
}
