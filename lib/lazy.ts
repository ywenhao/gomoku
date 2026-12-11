/**
 * 惰性只读数组：保持对外只读数组接口不变，直到首次读取元素或属性时才解析底层数据，
 * 避免在应用冷启动阶段解析或构建大型题库。
 */
export function lazyArray<T>(load: () => readonly T[]): readonly T[] {
  let cached: readonly T[] | null = null;
  const resolve = () => (cached ??= load());
  return new Proxy([] as unknown as readonly T[], {
    get(_target, prop) {
      const arr = resolve();
      const value = Reflect.get(arr, prop, arr);
      return typeof value === "function" ? value.bind(arr) : value;
    },
    has(_target, prop) {
      return Reflect.has(resolve(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(resolve());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(resolve(), prop);
    },
  });
}
