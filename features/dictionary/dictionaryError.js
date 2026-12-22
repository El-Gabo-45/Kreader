export class DictionaryError extends Error {
  constructor(message, code = "invalid") {
    super(message);
    this.name = "DictionaryError";
    this.code = code;
  }
}
