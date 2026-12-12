# helmfile-action

Setup [Helmfile](https://github.com/helmfile/helmfile) and [Helm](https://github.com/helm/helm) for use in GitHub Actions.

This action works on Linux, macOS and Windows

```yaml
- uses: helmfile/helmfile-action@v2.2.0
  with:
    helmfile-args: apply
```

## Optional Inputs

- `helmfile-args` : helmfile arguments. Required.
- `helmfile-version` : helmfile version. Default `"latest"`.
- `helmfile-workdirectory` : helmfile working directory. Default `"."`
- `helm-version` : Helm version. Default `"latest"`
- `helm-plugins` : Comma separated list of Helm plugins to install. Default `https://github.com/databus23/helm-diff`. Supports version pinning using `@version` suffix (e.g., `https://github.com/databus23/helm-diff@v3.1.3`).
- `helmfile-auto-init` : Whether to run `helmfile init` before running helmfile command. Default `"false"`. When enabled, the action installs `helm-version` first so the pinned version is used instead of the latest helm that `helmfile init` would install itself.
- `helmfile-kubeconfig-context` : Kubeconfig context. Default `""`, if not empty, it will be written to `$HOME/.kube/config`
- `helm-diff-color`: Enable helm diff plugin color output. Default `"true"`.

Example with optional inputs

```yaml
- uses: helmfile/helmfile-action@v2.2.0
  with:
    helmfile-version: 'v0.150.0'
    helm-version: 'v3.11.0'
    helm-plugins: >
      https://github.com/databus23/helm-diff@v3.1.3,
      https://github.com/jkroepke/helm-secrets@v4.2.2
    helmfile-args: apply --environment prod
    helmfile-auto-init: 'false'
```

## Outputs

- `exit-code` : Exit code of helmfile. Useful to handle diff `--detailed-exitcode`.
- `helmfile-stdout` : Standard output of helmfile command.
- `helmfile-stderr` : Error output of helmfile command. Empty unless the command failed — helmfile logs progress (e.g. `Building dependency ...`) to stderr even on success, and that noise is not surfaced here.
- `helmfile-stdout-base64` : `helmfile-stdout`, base64-encoded.
- `helmfile-stderr-base64` : `helmfile-stderr`, base64-encoded.

See [Safe handling of outputs](#safe-handling-of-outputs) below before interpolating any of these into another step.

### Safe handling of outputs

Helmfile output can contain arbitrary chart-rendered content: quotes, newlines
and shell metacharacters. Never interpolate the raw `helmfile-stdout` /
`helmfile-stderr` outputs directly into a `run:` step — GitHub Actions bakes
`${{ }}` expressions verbatim into the generated shell script, so any YAML
diff containing e.g. `; More info: ...` is executed as shell commands and the
step fails with `command not found` (exit code 127). Prefer one of:

```yaml
# 1. Pass the output through an environment variable (no interpolation):
- name: Show diff
  env:
    HELMFILE_STDOUT: ${{ steps.helmfile.outputs.helmfile-stdout }}
  run: printf '%s' "$HELMFILE_STDOUT"

# 2. Use the base64 outputs when the value must go through an expression:
- name: Decode diff
  env:
    HELMFILE_STDOUT_B64: ${{ steps.helmfile.outputs.helmfile-stdout-base64 }}
  run: printf '%s' "$HELMFILE_STDOUT_B64" | base64 --decode
```

Use `base64 --decode` (not `-d`) so it works on both Linux (GNU coreutils) and
macOS (BSD) runners.

> [!NOTE]
> The runner caps a single output value at ~1 MB, and base64 inflates content
> by ~33%. For very large diffs, upload the value as an artifact instead of
> passing it through outputs.

The same applies when embedding the output in `github-script` or PR comments:
use `core.getInput`/environment variables instead of `${{ }}`.

## Build action (for maintainer)

```
$ npm install
$ npm run all
```

> `dist/*` should be included in commit.
