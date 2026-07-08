// Tag executions started by the cron trigger.
return [{ json: { source: 'schedule', requestedAt: new Date().toISOString() } }];
