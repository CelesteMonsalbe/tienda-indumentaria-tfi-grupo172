// Pantalla provisoria para las secciones que todavía no están hechas.
export function EnConstruccion({ titulo }: { titulo: string }) {
    return (
        <section>
            <h2>{titulo}</h2>
            <p>En construcción.</p>
        </section>
    );
}