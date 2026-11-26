export const PACKS = [
  {
    host: 'gemini',
    id: 'gemini-cli',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/gemini-cli',
    required: ['gemini-extension.json', 'GEMINI.md'],
    install: 'gemini extensions install <this directory>',
    commands: { format: 'toml', directory: 'commands' }
  },
  {
    host: 'kiro',
    id: 'kiro',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/kiro',
    required: ['POWER.md', 'mcp.json', 'steering/modcrafting.md'],
    install: 'Kiro > Powers > Add Power from Local Path',
    commands: null
  },
  {
    host: 'qwen',
    id: 'qwen-code',
    kind: 'installable',
    template: 'plugins/modcrafting-agent-packs/qwen-code',
    required: ['qwen-extension.json', 'QWEN.md'],
    install: 'qwen extensions install <this directory>',
    commands: { format: 'markdown', directory: 'commands', argsPlaceholder: '{{args}}', argumentHint: false }
  },
  {
    host: 'amazon-q',
    id: 'amazon-q',
    kind: 'starter',
    template: null,
    required: ['README.md', 'mcp-snippet.json', '.amazonq/rules/modcrafting.md'],
    rules: '.amazonq/rules/modcrafting.md',
    commands: null
  },
  {
    host: 'goose',
    id: 'goose',
    kind: 'starter',
    template: null,
    required: ['README.md', 'mcp-snippet.json', 'AGENTS.md'],
    rules: 'AGENTS.md',
    globalRules: '.goosehints',
    commands: null
  },
  {
    host: 'crush',
    id: 'crush',
    kind: 'starter',
    template: null,
    required: ['README.md', 'mcp-snippet.json', 'CRUSH.md'],
    rules: 'CRUSH.md',
    globalRules: 'CRUSH.md',
    commands: null
  }
]

export const PACK_BY_HOST = new Map(PACKS.map((pack) => [pack.host, pack]))
