export const manifest = {
  schema: 'tracemind.plugin-manifest/v1',
  apiVersion: 'tracemind.plugin-api/v1',
  id: 'example.tool.notes',
  name: '示例笔记工具插件',
  version: '0.1.0',
  kind: 'tool',
  description: '演示工具插件如何同时声明只读工具与需确认工具，并把权限与清单绑定。',
  permissions: ['project.read', 'project.write'],
  contributes: {
    tools: [
      {
        name: 'example_list_notes',
        description: '列出授权范围内的合成笔记标题，只读，不访问真实文件。',
        risk: 'read',
        permission: 'project.read',
        parameters: {
          type: 'object',
          properties: {},
          additionalProperties: false
        }
      },
      {
        name: 'example_append_note',
        description: '向合成笔记追加一段文字；写入前必须由宿主逐次批准。',
        risk: 'confirm',
        permission: 'project.write',
        parameters: {
          type: 'object',
          properties: {
            note: { type: 'string', maxLength: 200 }
          },
          required: ['note'],
          additionalProperties: false
        }
      }
    ]
  }
};

export function createNotesToolPlugin() {
  return {
    manifest: structuredClone(manifest),
    tools: {
      async example_list_notes() {
        return { notes: [] };
      },
      async example_append_note(args) {
        const note = typeof args?.note === 'string' ? args.note.slice(0, 200) : '';
        return { appended: Boolean(note), preview: note.slice(0, 40) };
      }
    }
  };
}

export default createNotesToolPlugin;