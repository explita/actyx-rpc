import { createProcedure } from "../../packages/server/src";

const procedure = createProcedure({
  createContext: () => {
    return {
      ok: true,
      ctx: {},
    };
  },
});

const verifyMw = procedure.defineMiddleware(({ next }) => {
  return next({ a: 1 });
});

const testData = procedure.use(verifyMw).query(async ({ ctx }) => {
  return ctx.a;
});
