import type EmbedBuilderPlugin from '../Plugin.js';

import { ApplyErrorCode } from './applyProperty.js';
import { EmbedProblem } from './builderState.js';

type Translator = Awaited<ReturnType<EmbedBuilderPlugin['t']>>;

export const applyErrorText = (t: Translator, code: ApplyErrorCode): string => {
 const texts: Record<ApplyErrorCode, () => string> = {
  [ApplyErrorCode.InvalidColor]: t.base.errors.invalidColor,
  [ApplyErrorCode.InvalidTimestamp]: t.errors.invalidTimestamp,
  [ApplyErrorCode.InvalidUrl]: t.errors.invalidUrl,
  [ApplyErrorCode.NoFieldSelected]: t.errors.noFieldSelected,
 };
 return texts[code]();
};

export const embedProblemText = (t: Translator, problem: EmbedProblem): string => {
 const texts: Record<EmbedProblem, () => string> = {
  [EmbedProblem.TooLong]: t.errors.tooLong,
  [EmbedProblem.InvalidUrl]: t.errors.invalidUrl,
  [EmbedProblem.EmptyField]: t.errors.emptyField,
 };
 return texts[problem]();
};
