// Only bundled layouts run here. Entry names from a manifest are never URLs.
export function layout({slot, selected, receipts}) {
  switch (slot) {
    case 'sidebar.item': return ['open'];
    case 'knowledge.panel': return selected ? ['documents'] : ['empty'];
    case 'task.panel': return ['progress'];
    case 'message.card': return receipts ? ['receipts'] : ['pending'];
    case 'settings.section': return ['privacy'];
    default: throw Error('未知槽位');
  }
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    self.postMessage({revision:data.revision, blocks:layout(data)});
  };
}
