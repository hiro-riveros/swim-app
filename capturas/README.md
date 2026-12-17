# Avance del desarrollo por fase

Capturas del 16 de diciembre de 2026 con datos ficticios. Cada pantalla está en la fase que la creó y se ve como es hoy, con las
mejoras de las fases siguientes. Se regeneran con `npm run capturas`.

Las fases 0 (prueba técnica) y 1 (base de datos) no tienen pantallas.

## Fase 2: acceso y personas

**Entrada con correo y clave**

![Entrada con correo y clave](fase-2-acceso/01-entrar.png)

**Cada persona crea su clave con un enlace por correo**

![Cada persona crea su clave con un enlace por correo](fase-2-acceso/02-clave-nueva.png)

**Nadadores, entrenadores y administración**

![Nadadores, entrenadores y administración](fase-2-acceso/03-personas.png)

**Crear una ficha, con su rol y su nivel**

![Crear una ficha, con su rol y su nivel](fase-2-acceso/04-persona-nueva.png)

## Fase 3: agenda de pistas y clases

**Agenda del día: cada columna es una pista y cada bloque, una clase**

![Agenda del día: cada columna es una pista y cada bloque, una clase](fase-3-agenda/01-agenda.png)

**Clases del club, con horario, pistas y plazas**

![Clases del club, con horario, pistas y plazas](fase-3-agenda/02-clases.png)

**Crear una clase: piscina, pistas, días, horario y cupo**

![Crear una clase: piscina, pistas, días, horario y cupo](fase-3-agenda/03-clase-nueva.png)

**Inscribir y dar de baja nadadores**

![Inscribir y dar de baja nadadores](fase-3-agenda/04-inscripciones.png)

**Piscinas con su largo, pistas y horario**

![Piscinas con su largo, pistas y horario](fase-3-agenda/05-piscinas.png)

**La agenda en el móvil**

![La agenda en el móvil](fase-3-agenda/06-agenda-movil.png)

**Nadador: sus próximas clases**

![Nadador: sus próximas clases](fase-3-agenda/07-nadador-semana.png)

## Fase 4: asistencia, tiempos y habilidades

**Entrenador, en el móvil: las clases de hoy**

![Entrenador, en el móvil: las clases de hoy](fase-4-evolucion/01-entrenador-hoy.png)

**Pasar lista: asistencia, metros y esfuerzo**

![Pasar lista: asistencia, metros y esfuerzo](fase-4-evolucion/02-pasar-lista.png)

**Ficha del nadador: tiempos, metros, plan y habilidades**

![Ficha del nadador: tiempos, metros, plan y habilidades](fase-4-evolucion/03-ficha-del-nadador.png)

**Eliminar un tiempo mal anotado, desde la tabla de tiempos**

![Eliminar un tiempo mal anotado, desde la tabla de tiempos](fase-4-evolucion/04-tiempo-eliminar.png)

**Nadador: evolución de tiempos, metros y habilidades**

![Nadador: evolución de tiempos, metros y habilidades](fase-4-evolucion/05-nadador-progreso.png)

## Fase 5: planes de entrenamiento

**Planes de entrenamiento por nivel y quién sigue cada uno**

![Planes de entrenamiento por nivel y quién sigue cada uno](fase-5-planes/01-planes.png)

**Asignar un plan a varios nadadores**

![Asignar un plan a varios nadadores](fase-5-planes/02-plan-asignar.png)

**Nadador: su plan y lo que lleva hecho**

![Nadador: su plan y lo que lleva hecho](fase-5-planes/03-nadador-plan.png)

## Fase 6: uso de pistas

**Horas reservadas frente a horas abiertas**

![Horas reservadas frente a horas abiertas](fase-6-informes/01-uso-de-pistas.png)

## Fase 7: editar clases, piscinas, fichas y clubs

**Editar o terminar una clase, sin tocar lo ya entrenado**

![Editar o terminar una clase, sin tocar lo ya entrenado](fase-7-gestion/01-clase-editar.png)

**Eliminar una ficha pide escribir el nombre para confirmar**

![Eliminar una ficha pide escribir el nombre para confirmar](fase-7-gestion/02-persona-eliminar.png)

**Editar una piscina: horario y cantidad de pistas**

![Editar una piscina: horario y cantidad de pistas](fase-7-gestion/03-piscina-editar.png)

**Clubs que administras: crear, renombrar y cambiar de uno a otro**

![Clubs que administras: crear, renombrar y cambiar de uno a otro](fase-7-gestion/04-clubs.png)

**Crear un club, con su hora local**

![Crear un club, con su hora local](fase-7-gestion/05-club-nuevo.png)

## Fase 8: editar planes y niveles

**Editar un plan: lo que alguien ya hizo no se puede quitar**

![Editar un plan: lo que alguien ya hizo no se puede quitar](fase-8-planes-y-niveles/01-plan-editar.png)

**Archivar un plan conserva lo que cada uno entrenó**

![Archivar un plan conserva lo que cada uno entrenó](fase-8-planes-y-niveles/02-plan-archivar.png)

**Quitar el plan a un nadador**

![Quitar el plan a un nadador](fase-8-planes-y-niveles/03-plan-quitar.png)

**Niveles: las flechas cambian el orden y el lápiz corrige un objetivo**

![Niveles: las flechas cambian el orden y el lápiz corrige un objetivo](fase-8-planes-y-niveles/04-niveles.png)

**Renombrar o eliminar un nivel**

![Renombrar o eliminar un nivel](fase-8-planes-y-niveles/05-nivel-editar.png)

## Fase 9: barra lateral y colores cálidos

**La barra lateral: arriba lo de cada día, debajo la configuración del club**

![La barra lateral: arriba lo de cada día, debajo la configuración del club](fase-9-diseno/01-barra-lateral.png)

**En el móvil, las secciones de entrenadores y nadadores quedan abajo, a mano**

![En el móvil, las secciones de entrenadores y nadadores quedan abajo, a mano](fase-9-diseno/02-movil-secciones.png)

**En el móvil, la barra lateral se abre como panel**

![En el móvil, la barra lateral se abre como panel](fase-9-diseno/03-movil-menu.png)

## Fases 10 a 12: servidor en Go y Docker

**La web, servida por Go desde Docker en localhost:8090**

![La web, servida por Go desde Docker en localhost:8090](fase-10-go-docker/01-entrar.png)

**Pedir un enlace responde lo mismo exista o no la cuenta**

![Pedir un enlace responde lo mismo exista o no la cuenta](fase-10-go-docker/02-enlace-pedido.png)

**El correo con el enlace, en Mailpit (localhost:8035): nada sale de tu equipo**

![El correo con el enlace, en Mailpit (localhost:8035): nada sale de tu equipo](fase-10-go-docker/03-correo.png)
