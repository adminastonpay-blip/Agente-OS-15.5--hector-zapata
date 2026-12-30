// Minimal Node-test shim for Cloudflare's runtime-only module.
// The Worker entrypoint imports this module transitively to declare Workflow
// classes; the ML-DSA HTTP pipeline test does not execute WorkflowEntrypoint.
export class WorkflowEntrypoint {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
}
