import {jest} from '@jest/globals';

// Mock the dependencies BEFORE importing the code under test
jest.unstable_mockModule('@actions/core', () => ({
  getInput: jest.fn(),
  getBooleanInput: jest.fn(),
  setFailed: jest.fn(),
  setOutput: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  warning: jest.fn(),
  error: jest.fn(),
  startGroup: jest.fn(),
  endGroup: jest.fn(),
  addPath: jest.fn()
}));

jest.unstable_mockModule('@actions/exec', () => ({
  exec: jest.fn(),
  getExecOutput: jest.fn()
}));

jest.unstable_mockModule('../src/helm', () => ({
  installHelm: jest.fn(),
  installHelmPlugins: jest.fn()
}));

jest.unstable_mockModule('../src/helmfile', () => ({
  installHelmfile: jest.fn(),
  HelmfileInit: jest.fn()
}));

const core = (await import('@actions/core')) as any;
const {exec, getExecOutput} = await import('@actions/exec');
const {installHelm, installHelmPlugins} = await import('../src/helm');
const {installHelmfile, HelmfileInit} = await import('../src/helmfile');
const {run} = await import('../src/main');

const mockCore = core as jest.Mocked<typeof core>;
const mockExec = exec as jest.MockedFunction<typeof exec>;
const mockGetExecOutput = getExecOutput as jest.MockedFunction<
  typeof getExecOutput
>;
const mockInstallHelm = installHelm as jest.MockedFunction<typeof installHelm>;
const mockInstallHelmfile = installHelmfile as jest.MockedFunction<
  typeof installHelmfile
>;
const mockInstallHelmPlugins = installHelmPlugins as jest.MockedFunction<
  typeof installHelmPlugins
>;
const mockHelmfileInit = HelmfileInit as jest.MockedFunction<
  typeof HelmfileInit
>;

const defaultInputs: Record<string, string> = {
  'helmfile-args': 'diff --environment test',
  'helmfile-version': 'latest',
  'helmfile-workdirectory': '',
  'helm-version': 'latest',
  'helm-plugins': '',
  'helmfile-auto-init': 'false',
  'helmfile-kubeconfig-context': '',
  'helm-diff-color': ''
};

function getOutput(name: string): string | undefined {
  const call = mockCore.setOutput.mock.calls.find(c => c[0] === name);
  return call ? call[1] : undefined;
}

describe('run', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCore.getInput.mockImplementation((name: string) =>
      defaultInputs[name] !== undefined ? defaultInputs[name] : ''
    );
    mockExec.mockResolvedValue(0);
    mockInstallHelm.mockResolvedValue(undefined);
    mockInstallHelmfile.mockResolvedValue(undefined);
    mockInstallHelmPlugins.mockResolvedValue(undefined);
    mockHelmfileInit.mockResolvedValue(undefined);
  });

  it('clears helmfile-stderr when the command succeeds (exit 0)', async () => {
    mockGetExecOutput.mockResolvedValue({
      exitCode: 0,
      stdout: 'no changes',
      stderr: 'Building dependency release=apps, chart=example'
    });

    await run();

    expect(mockCore.setFailed).not.toHaveBeenCalled();
    expect(getOutput('exit-code')).toBe(0);
    expect(getOutput('helmfile-stdout')).toBe('no changes');
    expect(getOutput('helmfile-stderr')).toBe('');
  });

  it('clears helmfile-stderr when diff detects changes (exit 2)', async () => {
    mockGetExecOutput.mockResolvedValue({
      exitCode: 2,
      stdout: 'a: b',
      stderr: 'Building dependency release=apps, chart=example'
    });

    await run();

    expect(mockCore.setFailed).not.toHaveBeenCalled();
    expect(getOutput('exit-code')).toBe(2);
    expect(getOutput('helmfile-stdout')).toBe('a: b');
    expect(getOutput('helmfile-stderr')).toBe('');
  });

  it('keeps helmfile-stderr when the command fails (exit 1)', async () => {
    mockGetExecOutput.mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: 'Error: could not find release'
    });

    await run();

    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('failed with exit code 1')
    );
    expect(getOutput('exit-code')).toBe(1);
    expect(getOutput('helmfile-stdout')).toBe('');
    expect(getOutput('helmfile-stderr')).toBe('Error: could not find release');
  });

  it('exposes base64-encoded outputs safe for interpolation', async () => {
    const stdout =
      'kind:\n  description: \'Kind of the referent; More info: "x"\n';
    mockGetExecOutput.mockResolvedValue({
      exitCode: 0,
      stdout,
      stderr: ''
    });

    await run();

    expect(getOutput('helmfile-stdout-base64')).toBe(
      Buffer.from(stdout, 'utf8').toString('base64')
    );
    expect(getOutput('helmfile-stderr-base64')).toBe('');
  });

  it('base64-encodes stderr when the command fails', async () => {
    const stderr = "Error: unexpected '\\'; rm -rf /'";
    mockGetExecOutput.mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr
    });

    await run();

    expect(getOutput('helmfile-stderr')).toBe(stderr);
    expect(getOutput('helmfile-stderr-base64')).toBe(
      Buffer.from(stderr, 'utf8').toString('base64')
    );
  });

  it('runs the requested helmfile command', async () => {
    mockGetExecOutput.mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: ''
    });

    await run();

    expect(mockGetExecOutput).toHaveBeenCalledWith(
      'helmfile diff --environment test',
      [],
      expect.objectContaining({ignoreReturnCode: true})
    );
  });

  it('installs helm and runs helmfile init when auto-init is enabled', async () => {
    mockCore.getInput.mockImplementation((name: string) =>
      name === 'helmfile-auto-init' ? 'true' : (defaultInputs[name] ?? '')
    );
    mockGetExecOutput.mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: ''
    });

    await run();

    expect(mockInstallHelm).toHaveBeenCalled();
    expect(mockHelmfileInit).toHaveBeenCalled();
  });

  it('skips helmfile init when auto-init is disabled', async () => {
    mockGetExecOutput.mockResolvedValue({
      exitCode: 0,
      stdout: '',
      stderr: ''
    });

    await run();

    expect(mockInstallHelm).toHaveBeenCalled();
    expect(mockHelmfileInit).not.toHaveBeenCalled();
  });

  it('fails on an invalid helmfile-auto-init value', async () => {
    mockCore.getInput.mockImplementation((name: string) =>
      name === 'helmfile-auto-init' ? 'yes' : (defaultInputs[name] ?? '')
    );

    await run();

    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('helmfile-auto-init: yes is not a valid value')
    );
    expect(mockGetExecOutput).not.toHaveBeenCalled();
    // the finally block still emits outputs on early failure
    expect(getOutput('exit-code')).toBe(0);
    expect(getOutput('helmfile-stderr')).toBe('');
    expect(getOutput('helmfile-stderr-base64')).toBe('');
  });

  it('still sets outputs when installing helmfile fails', async () => {
    mockInstallHelmfile.mockRejectedValue(new Error('download failed'));

    await run();

    expect(mockCore.setFailed).toHaveBeenCalledWith('download failed');
    expect(mockGetExecOutput).not.toHaveBeenCalled();
    expect(getOutput('exit-code')).toBe(0);
    expect(getOutput('helmfile-stdout')).toBe('');
    expect(getOutput('helmfile-stdout-base64')).toBe('');
  });
});
