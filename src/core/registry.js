// Plugins are explicitly registered trusted adapters. Data imports cannot install code.
export class Registry {
  #plugins = new Map();
  register(plugin) {
    if (!plugin || !/^[a-z][a-z0-9-]+$/.test(plugin.id) ||
        typeof plugin.parse !== 'function' || !Array.isArray(plugin.capabilities) ||
        !plugin.name || !plugin.source || this.#plugins.has(plugin.id)) {
      throw new Error('Invalid or duplicate plugin');
    }
    this.#plugins.set(plugin.id, Object.freeze(plugin));
    return this;
  }
  get(id) {
    const plugin = this.#plugins.get(id);
    if (!plugin) throw new Error('Unknown plugin: ' + id);
    return plugin;
  }
  list() {
    return [...this.#plugins.values()].map(({parse, ...meta}) => meta);
  }
  import(id, text, filename) {
    return this.get(id).parse(text, filename);
  }
}
