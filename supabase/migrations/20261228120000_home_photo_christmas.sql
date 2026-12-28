-- Home: ripristina la foto di Natale (/labs/foto1.jpeg) al posto della foto di gruppo caricata su Storage.

update public.home_photo
set url = '/labs/foto1.jpeg',
    version = version + 1
where id = 1;
