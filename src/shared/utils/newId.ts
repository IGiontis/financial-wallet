/** An id for a record kept inside another document (an account, a business's line): the moment, and six random characters. */
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
