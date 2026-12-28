import { createSingleFlight } from './singleFlight';

test('ignores a call made while one is running, and accepts one after', async () => {
  const run = createSingleFlight();
  let finish = () => {};
  const task = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const first = run(task);
  await run(task);
  expect(task).toHaveBeenCalledTimes(1);
  finish();
  await first;
  const second = run(task);
  finish();
  await second;
  expect(task).toHaveBeenCalledTimes(2);
});

test('accepts calls again after a failure', async () => {
  const run = createSingleFlight();
  await expect(run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
  const next = jest.fn(async () => undefined);
  await run(next);
  expect(next).toHaveBeenCalled();
});
