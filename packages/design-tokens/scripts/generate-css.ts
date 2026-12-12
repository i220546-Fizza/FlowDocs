import { writeFileSync } from 'node:fs';

import { themeCss } from '../src/css.ts';

writeFileSync(new URL('../theme.css', import.meta.url), themeCss());
