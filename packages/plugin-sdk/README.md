# @tracemind/plugin-sdk

`@tracemind/plugin-sdk` is a zero-runtime-dependency reference SDK for the TraceMind UI harness. It defines a small, inspectable plugin contract so that UI contributors and host applications can agree on manifests, permissions, public events, and UI slots without coupling to any private backend.

This package is licensed under the MIT License. See the repository root `LICENSE` and `BRANDING.md`.

## What is included

- **Plugin manifest** (`tracemind.plugin-manifest/v1`): four plugin kinds — `knowledge`, `tool`, `engine`, and `ui` — with explicit permission declarations.
- **Catalog helpers** (`src/catalog.mjs`): `validatePluginCatalog` rejects duplicate plugin IDs, `summarizePlugin` produces UI-safe metadata, and `buildPluginCatalog` returns the frozen public catalog.
- **Public agent events** (`tracemind.agent-event/v1`): sanitized `plan`, `tool_call`, `approval`, `tool_result`, `verification`, `artifact`, and `status` events. Raw arguments, document bodies, credentials, and private receipts are rejected.
- **Reference host**: plugin registration, task-scoped permission grants, automatic read-only calls, per-call approval for confirm tools, and separation between private receipts and the public event ledger.
- **UI slots**: `sidebar.item`, `knowledge.panel`, `task.panel`, `message.card`, and `settings.section`. The SDK validates and lists slot contributions; the UI harness provides a reference slot host in `src/slots/`.
- **Example plugins**: `examples/readonly-knowledge`, `examples/notes-tool`, `examples/ui-knowledge-panel`, and `examples/local-engine`.
- **JSON Schemas**: `schema/plugin-manifest.schema.json` and `schema/agent-event.schema.json`.

## Minimal example

```js
import { createPluginHost } from './index.mjs';
import { createReadonlyKnowledgePlugin } from './examples/readonly-knowledge/plugin.mjs';

const host = createPluginHost();
host.register(createReadonlyKnowledgePlugin());
const task = host.createTask({
  goal: '查找手册资料',
  mode: 'readonly',
  permissions: ['project.read'],
  scope: { sources: [] }
});
console.log(await task.invoke('example_search_sources', { query: '手册' }));
const result = task.finish();
console.log(result.status, result.events.map(event => event.type));
```

Tools that write, execute code, access the network, or call a model must declare `risk: 'confirm'` and the matching permission. The host invokes the handler only when the task runs in `mode: 'confirm'`, the task explicitly grants the permission, and the `approve` callback returns `true`. A rejected call never reaches the handler and never produces a fabricated `tool_result`.

## Permission and evidence boundaries

- A manifest's `permissions` list is an upper bound; each task must grant the subset it actually needs via `createTask({ permissions })`.
- `knowledge` plugins may only use `project.read` with `read` tools. `ui` plugins cannot declare host permissions directly; they receive data through the host bridge.
- Public events contain only identifiers, enums, counts, exit codes, and digests. Raw arguments, result bodies, and error details stay in the host's private `getReceipt()`.
- `secrets` is reserved in the protocol but not grantable by the reference host.
- **Security note:** the reference host executes trusted, in-process plugins. It is not a sandbox and cannot isolate malicious Node.js code, filesystem access, or network access. Do not install unreviewed third-party plugins until an isolated runner, signing, and update process exists.

## Tests

From the repository root:

```bash
node --test packages/plugin-sdk/test/plugin-sdk.test.mjs
```

The suite covers example manifests and JSON schema ids, invalid manifests (unknown fields, duplicate ids, permission mismatches, path traversal, unknown slots), public event validation and redaction, read-only auto-approval, per-call approval and denial without fabricated receipts, duplicate registration errors, and unsupported `secrets` permissions.