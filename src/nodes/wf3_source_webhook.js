// Tag executions started by the manual webhook trigger.
return [{ json: { source: 'webhook', requestedAt: new Date().toISOString() } }];
