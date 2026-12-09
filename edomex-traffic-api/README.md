# Edomex Traffic API

Proyecto inicial en Node.js para investigar, adquirir y posteriormente consultar información de infracciones del Estado de México.

## Estado actual

Este repositorio contiene el esqueleto del monorepo y el primer microservicio `data-collector`. Todavía **no consulta multas por placa** y no contiene una conexión a una API oficial de consulta. Antes de implementar la extracción se deben verificar las fuentes, sus condiciones de uso, cobertura y mecanismos de acceso autorizados.

## Arquitectura prevista

- `apps/api-gateway`: entrada HTTP para clientes.
- `services/data-collector`: adquisición de conjuntos de datos autorizados.
- `services/infractions-query`: consultas por placa.
- `services/normalization`: limpieza y normalización.
- `services/data-service`: persistencia y acceso a datos.
- `packages/shared`: utilidades y contratos compartidos.
- `database`: migraciones y semillas de MySQL.

Los servicios podrán ejecutarse independientemente. Para el MVP pueden utilizar una misma instancia local de MySQL, manteniendo separados los esquemas y las responsabilidades.

## Requisitos

- Node.js 22 LTS o superior
- npm
- MySQL 8 (se incorporará en una etapa posterior)

## Instalación

Desde la raíz:

```bash
npm install
```

Copia `.env.example` como `.env` si necesitas personalizar la configuración:

```bash
cp .env.example .env
```

En PowerShell:

```powershell
Copy-Item .env.example .env
```

## Ejecutar el Data Collector

```bash
npm run dev:collector
```

También puedes ejecutarlo sin modo watch:

```bash
npm run start:collector
```

El servicio inicializa el logger y muestra el estado de configuración. Aún no descarga archivos: primero debemos registrar y verificar fuentes oficiales y sus condiciones de acceso.

## Pruebas

```bash
npm test
```

## Fuentes y alcance

Portal oficial de consulta de infracciones del Estado de México:
https://infracciones.edomex.gob.mx/

No se debe asumir que el portal ofrece una API pública. No se deben evadir CAPTCHA, autenticación, límites ni otros controles. El proyecto debe utilizar conjuntos de datos públicos o mecanismos de acceso expresamente autorizados.

También hay que distinguir las infracciones estatales de las municipales. La cobertura real se documentará por fuente y no se anunciará como completa si solo incluye una parte de los registros.

## Próximas etapas

1. Inventariar fuentes oficiales y condiciones de reutilización.
2. Confirmar qué datos contienen placa, folio, fecha, motivo, importe y estado.
3. Documentar cobertura temporal y territorial.
4. Diseñar el modelo MySQL a partir de campos verificados.
5. Implementar importación ETL, deduplicación y trazabilidad.
6. Desarrollar el servicio de consulta y documentar la cobertura de sus resultados.
