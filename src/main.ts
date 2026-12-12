import * as core from '@actions/core';
import * as exec from '@actions/exec';
import {installHelm, installHelmPlugins} from './helm';
import {installHelmfile, HelmfileInit} from './helmfile';
import * as fs from 'fs';

export async function run(): Promise<void> {
  let processExitCode = 0;
  let helmfileStdout = '';
  let helmfileStderr = '';

  try {
    const helmfileArgs = core.getInput('helmfile-args');
    const helmfileVersion = core.getInput('helmfile-version');
    const helmfileWorkDirectory = core.getInput('helmfile-workdirectory');
    const helmVersion = core.getInput('helm-version');
    const helmPlugins = core.getInput('helm-plugins');
    const helmfileAutoInit = core.getInput('helmfile-auto-init');
    const helmfileKubeconfigContext = core.getInput(
      'helmfile-kubeconfig-context'
    );
    const helmDiffColor = core.getInput('helm-diff-color');

    core.debug(`helmfile-args: ${helmfileArgs}`);
    core.debug(`helmfile-version: ${helmfileVersion}`);
    core.debug(`helmfile-workdirectory: ${helmfileWorkDirectory}`);
    core.debug(`helm-version: ${helmVersion}`);
    core.debug(`helm-plugins: ${helmPlugins}`);
    core.debug(`helmfile-auto-init: ${helmfileAutoInit}`);
    core.debug(`helm-diff-color: ${helmDiffColor}`);

    core.startGroup('Install helmfile');
    await Promise.all([installHelmfile(helmfileVersion)]);
    core.endGroup();

    switch (helmfileAutoInit) {
      case 'false':
        core.startGroup('Install helm');
        await Promise.all([installHelm(helmVersion)]);
        core.endGroup();
        break;
      case 'true':
        // Install helm first so the user's helm-version pin is honored:
        // `helmfile init` only installs helm itself when none is found on
        // PATH, and its own install always takes the latest release. Older
        // helmfile releases then fail against helm v4 (e.g. `helm version
        // --client` was removed in v4). See issue #816.
        core.startGroup('Install helm');
        await Promise.all([installHelm(helmVersion)]);
        core.endGroup();
        core.startGroup('helmfile init');
        await Promise.all([HelmfileInit()]);
        core.endGroup();
        break;
      default:
        core.setFailed(
          `helmfile-auto-init: ${helmfileAutoInit} is not a valid value. Valid values are 'true' or 'false'`
        );
        return;
    }

    if (helmPlugins.length > 0) {
      core.startGroup('Install helm plugins');
      await installHelmPlugins(helmPlugins.split(','));
      core.endGroup();
    }

    if (helmfileKubeconfigContext.length > 0) {
      core.startGroup('Set helmfile-kubeconfig-context');
      const mkdirExitcode = await exec.exec('mkdir -p ~/.kube', [], {
        ignoreReturnCode: true
      });
      if (mkdirExitcode !== 0) {
        throw new Error(
          `The process 'mkdir -p ~/.kube' failed with exit code ${mkdirExitcode}`
        );
      }

      const helmfileKubeconfigContextFile = `${process.env.HOME}/.kube/config`;
      fs.promises.writeFile(
        helmfileKubeconfigContextFile,
        helmfileKubeconfigContext
      );
      core.endGroup();
    }

    const options: exec.ExecOptions = {};
    if (helmfileWorkDirectory != '') {
      options.cwd = helmfileWorkDirectory;
    }
    options.ignoreReturnCode = true;
    options.env = {
      HELM_DIFF_COLOR: helmDiffColor,
      ...process.env
    };

    const result = await exec.getExecOutput(
      `helmfile ${helmfileArgs}`,
      [],
      options
    );

    processExitCode = result.exitCode;
    helmfileStdout = result.stdout;
    helmfileStderr = result.stderr;

    // helmfile logs progress (e.g. "Building dependency ...") to stderr even
    // when the command succeeds, so only surface stderr as an output when the
    // command actually failed. Exit code 2 still counts as success here
    // (helm-diff --detailed-exitcode: changes detected). See issue #267.
    if (processExitCode === 0 || processExitCode === 2) {
      helmfileStderr = '';
    }

    if (processExitCode !== 0 && processExitCode !== 2) {
      throw new Error(
        `The process 'helmfile ${helmfileArgs}' failed with exit code ${processExitCode}`
      );
    }
  } catch (error) {
    if (error instanceof Error) core.setFailed(error.message);
  } finally {
    core.setOutput('exit-code', processExitCode);
    core.setOutput('helmfile-stdout', helmfileStdout);
    core.setOutput('helmfile-stderr', helmfileStderr);
    // helmfile output can contain arbitrary chart-rendered content (quotes,
    // newlines, shell metacharacters). Interpolating the raw outputs into a
    // `run:` step via ${{ }} makes the runner bake that content into the
    // generated shell script verbatim, which fails the step with spurious
    // errors (e.g. "command not found", exit code 127). See issue #516. The
    // base64 variants below are always safe to interpolate; decode them in a
    // later step instead of using the raw outputs directly.
    core.setOutput(
      'helmfile-stdout-base64',
      Buffer.from(helmfileStdout, 'utf8').toString('base64')
    );
    core.setOutput(
      'helmfile-stderr-base64',
      Buffer.from(helmfileStderr, 'utf8').toString('base64')
    );
  }
}

// Auto-run when executed as the action entrypoint (dist/index.js), but not
// when the module is imported under Jest — tests drive run() explicitly.
if (process.env.JEST_WORKER_ID === undefined) {
  run();
}
