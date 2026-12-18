import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  // Enum mappings in Postgres usually require raw SQL if we strictly want Postgres Enums.
  // We'll create string columns instead to simplify the migration or use raw enum creation.
  
  if (!(await knex.schema.hasTable("users"))) {
    await knex.schema.createTable("users", (table) => {
      table.uuid("id").primary().defaultTo(knex.fn.uuid());
      table.string("username").unique().notNullable();
      table.string("email").unique();
      table.string("phone").unique();
      table.string("passwordHash");
      table.string("firstName");
      table.string("lastName");
      table.string("avatar");
      table.string("provider").defaultTo("LOCAL");
      table.string("providerId");
      table.string("role").defaultTo("USER");
      table.boolean("isActive").defaultTo(true);
      table.boolean("isVerified").defaultTo(false);
      table.timestamp("lastLoginAt");
      table.timestamp("createdAt").defaultTo(knex.fn.now());
      table.timestamp("updatedAt").defaultTo(knex.fn.now());

      table.index(["email"]);
      table.index(["username"]);
      table.index(["phone"]);
      table.index(["role"]);
      table.index(["createdAt"]);
    });
  }

  if (!(await knex.schema.hasTable("problems"))) {
    await knex.schema.createTable("problems", (table) => {
      table.uuid("id").primary().defaultTo(knex.fn.uuid());
      table.string("title").notNullable();
      table.string("slug").unique().notNullable();
      table.string("difficulty").notNullable();
      table.specificType("tags", "text[]").defaultTo("{}");
      table.text("statement").notNullable();
      table.text("inputFormat");
      table.text("outputFormat");
      table.text("constraints");
      table.jsonb("examples");
      table.text("hints");
      table.text("solutionApproach");
      table.integer("timeLimit").defaultTo(1000);
      table.integer("memoryLimit").defaultTo(262144);
      table.integer("sourceLimit").defaultTo(50000);
      table.uuid("createdBy").references("id").inTable("users").onDelete("CASCADE");
      table.boolean("isPublic").defaultTo(false);
      table.timestamp("createdAt").defaultTo(knex.fn.now());
      table.timestamp("updatedAt").defaultTo(knex.fn.now());

      table.index(["slug"]);
      table.index(["difficulty"]);
      table.index(["createdBy"]);
      table.index(["isPublic"]);
      table.index(["createdAt"]);
    });
  }

  // Additional tables omitted for brevity, but would go here.
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("problems");
  await knex.schema.dropTableIfExists("users");
}
