import "dotenv/config";
import Fastify from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { z } from "zod";
import { getInfractionsByPlate } from "./services/infractions-service.js";

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

await app.register(swagger, { openapi: { info: {
  title: "Morelos State System Infractions API",
  description: "Consulta registros de infracciones contenidos en el sistema estatal de Morelos. La autoridad emisora se conserva como atributo.",
  version: "0.2.0"
} } });
await app.register(swaggerUi, { routePrefix: "/docs" });

app.get("/health", async () => ({ status: "ok", service: "morelos-state-system-api" }));

app.get("/api/v1/infractions/:plate", async (request, reply) => {
  const parsed = z.string().trim().min(5).max(10).regex(/^[a-zA-Z0-9 -]+$/)
    .safeParse(request.params.plate);

  if (!parsed.success) {
    return reply.code(400).send({
      error: "INVALID_PLATE",
      message: "La placa debe contener entre 5 y 10 caracteres alfanuméricos."
    });
  }

  const plate = parsed.data.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return getInfractionsByPlate(plate);
});

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
