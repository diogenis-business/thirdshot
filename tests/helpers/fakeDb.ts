/**
 * In-memory stand-in for the Prisma client, used by the Stripe tests.
 * It covers the query shapes the payment, refund and registration code uses:
 * equality where clauses (AND / OR / NOT, in / notIn / not, compound unique keys such as
 * `divisionId_userId`), create, createMany,
 * update, updateMany (with atomic increment and decrement), delete, deleteMany,
 * findUnique, findUniqueOrThrow, findFirst, findMany, count, and $transaction.
 * There is no rollback: a failed callback leaves earlier writes in place.
 */

export type Row = Record<string, any>;

type Delegate = {
  findUnique: (args?: any) => Promise<Row | null>;
  findUniqueOrThrow: (args?: any) => Promise<Row>;
  findFirst: (args?: any) => Promise<Row | null>;
  findMany: (args?: any) => Promise<Row[]>;
  count: (args?: any) => Promise<number>;
  create: (args?: any) => Promise<Row>;
  createMany: (args?: any) => Promise<{ count: number }>;
  update: (args?: any) => Promise<Row>;
  upsert: (args?: any) => Promise<Row>;
  updateMany: (args?: any) => Promise<{ count: number }>;
  delete: (args?: any) => Promise<Row>;
  deleteMany: (args?: any) => Promise<{ count: number }>;
};

const tables = new Map<string, Row[]>();
const delegates = new Map<string, Delegate>();
let idSeq = 0;

function table(name: string): Row[] {
  if (!tables.has(name)) tables.set(name, []);
  return tables.get(name)!;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isOperator(value: unknown): value is Row {
  return !!value && typeof value === "object" && !(value instanceof Date);
}

function matches(row: Row, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]) => {
    if (key === "AND") return (Array.isArray(cond) ? cond : [cond]).every((c) => matches(row, c));
    if (key === "OR") return (cond as any[]).some((c) => matches(row, c));
    if (key === "NOT") return !(Array.isArray(cond) ? cond : [cond]).some((c) => matches(row, c));
    const value = row[key];
    if (isOperator(cond)) {
      if ("in" in cond) return (cond.in as any[]).includes(value);
      if ("notIn" in cond) return !(cond.notIn as any[]).includes(value);
      if ("not" in cond) return value !== cond.not;
      if ("equals" in cond) return value === cond.equals;
      // A compound unique key, e.g. { divisionId_userId: { divisionId, userId } }: every field must match.
      return Object.entries(cond).every(([field, expected]) => row[field] === expected);
    }
    return value === cond;
  });
}

function applyData(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (isOperator(value) && "increment" in value) {
      row[key] = (row[key] ?? 0) + (value.increment as number);
    } else if (isOperator(value) && "decrement" in value) {
      row[key] = (row[key] ?? 0) - (value.decrement as number);
    } else {
      row[key] = value;
    }
  }
}

function pick(row: Row, select?: Row): Row {
  if (!select) return row;
  const out: Row = {};
  for (const [key, on] of Object.entries(select)) if (on) out[key] = row[key];
  return out;
}

function delegateFor(name: string): Delegate {
  const rows = () => table(name);
  const find = (where: any) => rows().find((r) => matches(r, where));
  return {
    async findUnique({ where, select }: any = {}) {
      const r = find(where);
      return r ? pick(clone(r), select) : null;
    },
    async findUniqueOrThrow({ where, select }: any = {}) {
      const r = find(where);
      if (!r) throw new Error(`${name} not found.`);
      return pick(clone(r), select);
    },
    async findFirst({ where, select }: any = {}) {
      const r = find(where);
      return r ? pick(clone(r), select) : null;
    },
    async findMany({ where, select }: any = {}) {
      return rows()
        .filter((r) => matches(r, where))
        .map((r) => pick(clone(r), select));
    },
    async count({ where }: any = {}) {
      return rows().filter((r) => matches(r, where)).length;
    },
    async create({ data, select }: any = {}) {
      const row: Row = { ...data };
      if (row.id == null) row.id = `${name}_${++idSeq}`;
      if (row.createdAt == null) row.createdAt = new Date();
      rows().push(row);
      return pick(clone(row), select);
    },
    async createMany({ data }: any = {}) {
      const list: Row[] = Array.isArray(data) ? data : [data];
      for (const d of list) {
        const row: Row = { ...d };
        if (row.id == null) row.id = `${name}_${++idSeq}`;
        if (row.createdAt == null) row.createdAt = new Date();
        rows().push(row);
      }
      return { count: list.length };
    },
    async update({ where, data, select }: any) {
      const r = find(where);
      if (!r) throw new Error(`Record to update not found (${name}).`);
      applyData(r, data);
      return pick(clone(r), select);
    },
    async upsert({ where, create, update, select }: any) {
      const r = find(where);
      if (r) {
        applyData(r, update);
        return pick(clone(r), select);
      }
      const row: Row = { ...create };
      if (row.id == null) row.id = `${name}_${++idSeq}`;
      if (row.createdAt == null) row.createdAt = new Date();
      rows().push(row);
      return pick(clone(row), select);
    },
    async updateMany({ where, data }: any) {
      let count = 0;
      for (const r of rows()) {
        if (matches(r, where)) {
          applyData(r, data);
          count += 1;
        }
      }
      return { count };
    },
    async delete({ where }: any) {
      const list = rows();
      const i = list.findIndex((r) => matches(r, where));
      if (i < 0) throw new Error(`Record to delete not found (${name}).`);
      const [removed] = list.splice(i, 1);
      return clone(removed);
    },
    async deleteMany({ where }: any = {}) {
      const list = rows();
      const keep = list.filter((r) => !matches(r, where));
      tables.set(name, keep);
      return { count: list.length - keep.length };
    },
  };
}

const base = {
  async $transaction(arg: any) {
    if (typeof arg === "function") return arg(fakePrisma);
    return Promise.all(arg);
  },
  async $executeRaw() {
    return 0;
  },
  async $queryRaw() {
    return [];
  },
};

/** Prisma-like client backed by the in-memory tables. */
export const fakePrisma: any = new Proxy(base, {
  get(target, prop) {
    if (prop in target) return (target as any)[prop];
    if (typeof prop !== "string" || prop === "then") return undefined;
    if (!delegates.has(prop)) delegates.set(prop, delegateFor(prop));
    return delegates.get(prop);
  },
});

export function resetDb() {
  tables.clear();
  idSeq = 0;
}

export function seedRow(name: string, row: Row) {
  table(name).push(clone(row));
}

export function tableRows(name: string): Row[] {
  return table(name);
}

export function tableRow(name: string, id: string): Row | undefined {
  return table(name).find((r) => r.id === id);
}
