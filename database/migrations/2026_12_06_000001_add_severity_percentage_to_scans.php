<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Estimated share of the leaf affected, from the experimental severity model. */
    public function up(): void
    {
        Schema::table('scans', function (Blueprint $table) {
            $table->decimal('severity_percentage', 4, 1)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('scans', fn (Blueprint $table) => $table->dropColumn('severity_percentage'));
    }
};
