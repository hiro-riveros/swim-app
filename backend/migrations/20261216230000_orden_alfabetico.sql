-- Los nombres se ordenan como en español: «Ángela» junto a «Ana», y sin separar
-- mayúsculas de minúsculas. El orden por defecto de la imagen compara códigos.
alter table clubs alter column name type text collate "es-x-icu";
alter table members alter column full_name type text collate "es-x-icu";
alter table pools alter column name type text collate "es-x-icu";
alter table classes alter column name type text collate "es-x-icu";
alter table training_plans alter column name type text collate "es-x-icu";
