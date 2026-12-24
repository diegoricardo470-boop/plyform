# Plyform

**Convierte modelos 3D en piezas para cortar con láser o imprimir en 3D, lámina por lámina.**
Libre y de código abierto. Funciona en el navegador, sin instalar nada.

[Read in English](README.md) · [Pruébalo en línea](https://diegoricardo470-boop.github.io/plyform/?lang=es) · [Licencia: GPL-3.0 o posterior](LICENSE)

![Plyform: una piedra cortada en retícula, junto a las hojas con las piezas acomodadas](docs/screenshot-waffle.png)

Plyform toma un modelo STL u OBJ y lo convierte en piezas planas: plano seriado, torsión, retícula, costillas, láminas radiales o desarrollos de papel. Acomoda las piezas en hojas y exporta archivos listos para cortadora láser o router CNC (SVG, DXF) o impresora 3D (STL). A diferencia de herramientas anteriores, **cada lámina se edita por separado** sin romper el modelo: moverla, girarla, abrir un hueco, vaciarla o quitarla.

Es una alternativa libre a herramientas descontinuadas como Autodesk 123D Make y Slicer for Fusion 360. Plyform es un proyecto independiente y no tiene relación con Autodesk.

## Técnicas

| Técnica | Qué hace | Estado |
|---|---|---|
| **Plano seriado** | Láminas paralelas apiladas y pegadas (en Z, X, Y o en cualquier dirección inclinada) | ✅ Disponible |
| **Torsión** | Láminas apiladas donde cada una gira un poco más, así el objeto se tuerce en espiral | ✅ Disponible |
| **Retícula (waffle)** | Dos juegos de costillas verticales con medias ranuras que se encajan sin pegamento | ✅ Disponible |
| **Costillas con espina** | Costillas encajadas en una a tres espinas centrales | ✅ Disponible |
| **Radial** | Láminas alrededor de un eje central, con anillos opcionales | ✅ Disponible |
| **Base ranurada** | Una placa de base con una ranura para cada costilla | ✅ Disponible |
| **Desarrollo (papercraft)** | Patrones planos con líneas de doblez y pestañas numeradas, como Pepakura | ✅ Disponible |

## Funciones

- **Edita cada lámina:** arrástrala en 3D, usa la herramienta de mover y girar, o escribe valores exactos ("mover 2 mm"). Con Shift y Ctrl seleccionas varias.
- **Materiales:** MDF, cartón corrugado, cartón gris, triplay, acrílico e impresión 3D, cada uno con sus espesores comunes y su kerf.
- **Láser, router CNC o impresión 3D:** cada proceso tiene sus ajustes. Kerf para el láser; diámetro de fresa, holgura y alivios dogbone o T-bone para el router; tamaño de placa y compensación horizontal para la impresora.
- **Cambia el modelo antes de rebanar:** córtalo, aplánalo o súmale un bloque o un cilindro. Tu archivo original no se altera.
- **Espesores combinados:** repite un patrón (por ejemplo 6 y 3 mm) o cambia el espesor de una sola lámina.
- **Ayudas de ensamble:** barrenos automáticos para pasadores, guías de pegado marcadas con el contorno de la lámina siguiente, y ranuras en la retícula.
- **Acomodo en hojas:** cada pieza se gira a su mejor posición y las piezas chicas se meten dentro de los huecos de las grandes.
- **Exportación:** SVG y DXF con capas de corte, marcado y grabado, o STL por placa o por lámina, todo en un solo .zip.
- **Cómodo de usar:** deshacer y rehacer, paleta de comandos (Ctrl+K), diagnósticos con arreglo en un clic, tema claro y oscuro, inglés y español.

## Cómo se usa

1. **Modelo:** abre un archivo STL u OBJ (o empieza con un ejemplo) y define su tamaño real.
2. **Seriado:** elige la técnica, el material y el espesor. Haz clic en cualquier lámina para ajustarla.
3. **Ensamble:** agrega pasadores o guías de pegado, o ajusta la holgura de las ranuras en la retícula.
4. **Hojas:** elige el tamaño de hoja o de cama de impresora y descarga los archivos.

También funcionan los enlaces directos, por ejemplo `?example=vase&tech=waffle&lang=es`.

## Correrlo en tu computadora

Plyform es HTML y módulos de JavaScript, sin compilación. Sirve la carpeta con cualquier servidor web estático y ábrela en el navegador:

```bash
git clone https://github.com/diegoricardo470-boop/plyform.git
cd plyform
python -m http.server 8000
# luego abre http://localhost:8000
```

Las librerías (three.js y Clipper) se cargan desde un CDN, así que necesitas conexión a internet.

## Colaborar

Se agradecen aportes: código, traducciones, modelos de ejemplo, documentación o reportes de errores. Lee [CONTRIBUTING.md](CONTRIBUTING.md) para empezar. Puedes escribir en español o en inglés.

## Licencia y créditos

Plyform fue creado por **Diego Navarro** (axia.di).

Es software libre bajo la [Licencia Pública General de GNU v3.0 o posterior](LICENSE). Puedes usarlo, estudiarlo, compartirlo y modificarlo. Si distribuyes una versión modificada, debe seguir bajo la misma licencia, conservar el crédito del autor original y usar otro nombre. Los detalles están en [NOTICE](NOTICE).

Los archivos que generas con Plyform (SVG, DXF, STL) y los objetos que haces con ellos son tuyos. La licencia solo cubre el programa.

Plyform usa three.js, three-mesh-bvh y three-bvh-csg (licencia MIT) y Clipper (Boost Software License 1.0).
