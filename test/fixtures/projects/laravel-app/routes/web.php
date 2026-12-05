<?php
/*
 * Laravel shop fixture: the web routes.
 */
use Illuminate\Support\Facades\Route;

Route::get('/', fn () => view('welcome'));
