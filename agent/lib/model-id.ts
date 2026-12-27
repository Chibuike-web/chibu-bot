/** Gateway model ids: `provider/model`, a safe charset, and a sane length. */
const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,79}$/i;
export const isModelId = (value: string): boolean => value.length <= 120 && MODEL_ID.test(value);
