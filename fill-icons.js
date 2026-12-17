import fs from 'fs';
import path from 'path';

const fillMap = {
    'bi-gear': 'bi-gear-fill',
    'bi-trash': 'bi-trash-fill',
    'bi-pencil': 'bi-pencil-fill',
    'bi-funnel': 'bi-funnel-fill',
    'bi-tag': 'bi-tag-fill',
    'bi-tags': 'bi-tags-fill',
    'bi-box-seam': 'bi-box-seam-fill',
    'bi-box': 'bi-box-fill',
    'bi-envelope': 'bi-envelope-fill',
    'bi-archive': 'bi-archive-fill',
    'bi-people': 'bi-people-fill',
    'bi-person-add': 'bi-person-plus-fill',
    'bi-airplane': 'bi-airplane-fill',
    'bi-geo-alt': 'bi-geo-alt-fill',
    'bi-floppy': 'bi-floppy-fill',
    'bi-cloud-arrow-up': 'bi-cloud-arrow-up-fill',
    'bi-palette': 'bi-palette-fill',
    'bi-plus-circle': 'bi-plus-circle-fill',
    'bi-check-circle': 'bi-check-circle-fill',
    'bi-person': 'bi-person-fill',
    'bi-truck': 'bi-truck-front-fill' // since truck-fill doesn't exist, truck-front-fill is an option, or just leave it. We will leave truck as truck if we don't map it. Let's map it to truck-front-fill just in case.
};

const publicDir = path.join(process.cwd(), 'public');
const files = fs.readdirSync(publicDir);

for (const file of files) {
    if (file.endsWith('.html') || file.endsWith('.js')) {
        const filePath = path.join(publicDir, file);
        let content = fs.readFileSync(filePath, 'utf8');

        // Replace based on map
        for (const [outline, filled] of Object.entries(fillMap)) {
            // Use regex with word boundaries to avoid double replacing (e.g. bi-box matching bi-box-seam)
            const regex = new RegExp(`\\b${outline}\\b(?!-fill|-)`, 'g');
            content = content.replace(regex, filled);
        }

        fs.writeFileSync(filePath, content, 'utf8');
    }
}
console.log('Done mapping to filled icons.');
