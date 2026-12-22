/**
 * natural-compare-lite 的最小类型声明
 *
 * 该包无随附类型, @types 也不存在; 项目只用到默认导出的比较函数.
 * 与 vanilla-jsoneditor 原生排序共用同一实现, 保证浅层/深度排序与原生语义一致.
 */
declare module "natural-compare-lite" {
  const naturalCompare: (a: string, b: string) => number;
  export default naturalCompare;
}
