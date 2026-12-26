import '@fontsource-variable/readex-pro';
import '@fontsource/gloock';
import '@fontsource/righteous/latin-400.css';
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import './office-fonts.css';

mount(App, { target: document.getElementById('app')! });
