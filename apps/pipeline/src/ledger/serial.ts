// Outgoing I/O lets requests interleave inside a Durable Object; a serializer runs its work one at a time.
export const createSerializer = () => {
  let tail: Promise<unknown> = Promise.resolve();
  return async <T>(work: () => Promise<T>): Promise<T> => {
    const previous = tail;
    const { promise, resolve } = Promise.withResolvers<null>();
    tail = promise;
    try {
      await previous;
      return await work();
    } finally {
      resolve(null);
    }
  };
};
