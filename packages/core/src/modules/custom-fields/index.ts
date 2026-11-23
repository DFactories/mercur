import { Module } from "@medusajs/framework/utils"
import CustomFieldsModuleService from "./services/custom-fields-module-service"
import customFieldsLoader, { runCustomFieldsMigrations } from "./loaders"

export const CUSTOM_FIELDS_MODULE = "custom_fields"

export { BaseField, EnumField, Field, CustomFieldsModuleOptions } from "@mercurjs/types"

export type { CustomFieldsModuleService }

export default {
    ...Module(CUSTOM_FIELDS_MODULE, {
        service: CustomFieldsModuleService,
        loaders: [customFieldsLoader],
    }),
    runMigrations: runCustomFieldsMigrations,
    // Without a revert of its own Medusa also builds its default scripts and
    // runs `runMigrations` twice. A rollback keeps the tables: their rows are data.
    revertMigration: async () => {},
}
