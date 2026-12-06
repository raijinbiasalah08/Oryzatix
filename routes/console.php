<?php

use Illuminate\Foundation\Inspiring;
use App\Models\RiceScan;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

/*
 * Give scans saved before percentages existed the same photo estimate a new scan gets.
 * Only scans with a photo estimate or no recorded level are touched; a farmer's own level is
 * never replaced. Safe to run repeatedly: scans that already have a percentage are skipped.
 */
Artisan::command('scans:estimate-severity {--limit=1000}', function () {
    $aliases = ['blast' => ['leaf blast', 'rice blast'], 'blb' => ['bacterial leaf blight', 'bacterial blight'],
        'brown_spot' => ['brown spot'], 'sheath_blight' => ['sheath blight'], 'tungro' => ['tungro']];
    $diseaseKey = function (?string $name) use ($aliases): ?string {
        $name = strtolower((string) $name);
        foreach ($aliases as $key => $names) {
            foreach ($names as $alias) {
                if (str_contains($name, $alias)) {
                    return $key;
                }
            }
        }
        return null;
    };
    $python = getenv('ORYZATIX_PYTHON') ?: (PHP_OS_FAMILY === 'Windows' ? 'python' : 'python3');
    $script = base_path('inference/estimate_saved_severity.py');
    $folder = sys_get_temp_dir().DIRECTORY_SEPARATOR.'oryzatix-severity-'.getmypid();
    @mkdir($folder, 0700, true);
    $updated = $skipped = 0;

    RiceScan::query()
        ->whereNull('severity_percentage')
        ->where(fn ($q) => $q->where('severity_source', 'model_estimated')
            ->orWhere(fn ($q) => $q->whereNull('severity_source')->where('severity', '!=', 'healthy')))
        ->orderBy('id')->limit((int) $this->option('limit'))
        ->get()->chunk(20)->each(function ($scans) use ($diseaseKey, $python, $script, $folder, &$updated, &$skipped) {
            $items = [];
            foreach ($scans as $scan) {
                $key = $diseaseKey($scan->disease_name);
                $bytes = null;
                if (is_string($scan->image_data) && preg_match('/^data:image\/[a-z]+;base64,(.+)$/s', $scan->image_data, $match)) {
                    $bytes = base64_decode($match[1], true) ?: null;
                } elseif ($scan->image_path && Storage::disk('public')->exists($scan->image_path)) {
                    $bytes = Storage::disk('public')->get($scan->image_path);
                }
                if (!$key || !$bytes) {
                    $skipped++;
                    continue;
                }
                $path = $folder.DIRECTORY_SEPARATOR.$scan->id.'.img';
                file_put_contents($path, $bytes);
                $items[] = ['id' => $scan->id, 'path' => $path, 'disease_key' => $key];
            }
            if (!$items) {
                return;
            }
            $process = proc_open([$python, $script], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes, base_path(), null, ['bypass_shell' => true]);
            if (!is_resource($process)) {
                $this->error('Could not start the severity estimator.');
                return false;
            }
            fwrite($pipes[0], json_encode($items));
            fclose($pipes[0]);
            $output = stream_get_contents($pipes[1]);
            $errors = stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($process);
            foreach ($items as $item) {
                @unlink($item['path']);
            }
            if (trim($errors) !== '') {
                $this->warn(trim($errors));
            }
            $estimates = collect(json_decode((string) $output, true) ?: [])->keyBy('id');
            foreach ($scans as $scan) {
                $estimate = $estimates->get($scan->id);
                $level = $estimate['level'] ?? null;
                $percentage = is_numeric($estimate['percentage'] ?? null) ? round((float) $estimate['percentage'], 1) : null;
                // A photo estimate keeps its level: add the percentage only when the re-estimate agrees.
                $agrees = $scan->severity_source !== 'model_estimated' || $level === $scan->severity;
                if (!in_array($level, ['mild', 'moderate', 'severe'], true) || $percentage === null || !$agrees) {
                    $skipped += $estimate ? 1 : 0;
                    continue;
                }
                $changed = RiceScan::whereKey($scan->id)->whereNull('severity_percentage')
                    ->where(fn ($q) => $scan->severity_source === 'model_estimated'
                        ? $q->where('severity_source', 'model_estimated')
                        : $q->whereNull('severity_source'))
                    ->update(['severity' => $level, 'severity_source' => 'model_estimated', 'severity_percentage' => $percentage]);
                $updated += $changed;
            }
        });
    @rmdir($folder);
    $this->info("Severity estimates added to {$updated} older scans; {$skipped} could not be estimated.");
})->purpose('Add photo severity estimates and percentages to scans saved before they existed');
