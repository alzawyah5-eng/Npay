// Sequential controller calls share the surrounding test transaction on npay_local.
export function rollbackPool(client) {
  const boundaries = {
    BEGIN: 'SAVEPOINT api_call',
    'BEGIN ISOLATION LEVEL REPEATABLE READ': 'SAVEPOINT api_call',
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY': 'SAVEPOINT api_call',
    COMMIT: 'RELEASE SAVEPOINT api_call',
    ROLLBACK: 'ROLLBACK TO SAVEPOINT api_call',
  };
  return {
    query: (...args) => client.query(...args),
    connect: async () => ({
      query: (sql, values) => client.query(boundaries[sql] ?? sql, values),
      release() {},
    }),
  };
}
