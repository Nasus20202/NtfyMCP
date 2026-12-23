import { requestLogger as sharedRequestLogger } from '@mcp-commons/worker';

import { pathOf } from './errors.ts';

export { PLACEMENT_HEADER, placementFrom } from '@mcp-commons/worker';

/** Logs requests, with the topic in a topic endpoint's path redacted. */
export const requestLogger = (logger: Parameters<typeof sharedRequestLogger>[0]) =>
  sharedRequestLogger(logger, pathOf);
