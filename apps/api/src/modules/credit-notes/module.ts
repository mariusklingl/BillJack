import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type CreditNotesDeps } from './deps.ts';
import { correctionRoutes } from './routes.ts';

// The module is called `corrections` because its name is the URL segment
// (`/api/v1/corrections`); the folder keeps the name of the architecture plan. The interface
// says "Rechnungskorrektur" and "Stornorechnung" – never "Gutschrift".

/** The module with its renderer; tests pass one that records or fails. */
export function createCreditNotesModule(deps: CreditNotesDeps = defaultDeps) {
  return defineModule({ name: 'corrections', routes: correctionRoutes(deps) });
}

export const creditNotesModule = createCreditNotesModule();
